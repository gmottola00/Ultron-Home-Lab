"""Projects: the page where a repository and its app are one thing.

The list is a file on a branch of its own in the infra repo, ``ultron-projects``,
which shares no history with ``main`` and which ArgoCD does not watch. It needs
no database, survives a restart, and every change to it is a commit.

Three calls here change something a person can feel, and each one is a press on
a button that has to be held:

- merging a pull request of the project, at the exact commit that was on screen;
- moving the app to another version, which is a pull request on the infra repo
  that changes ``newTag`` and is merged at once. ArgoCD does the rest;
- creating a repository.

No model is involved, and nothing here talks to the cluster except to read it.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, TypeVar

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from quaerium.agents import get_logger

from jarvis.api.deps import Services, services
from jarvis.api.fetch import attempt, upstream_http_error
from jarvis.api.routers import delivery
from jarvis.core.console import AppDelivery
from jarvis.core.kustomize import replace_tag
from jarvis.core.projects import (
    Build,
    ProjectApp,
    ProjectCommit,
    ProjectEntry,
    ProjectOptions,
    ProjectPull,
    ProjectsOverview,
    ProjectView,
    PullCheck,
    PullDetail,
    PullFile,
    RepoOption,
    commit_title,
    dump_entries,
    first_parents,
    load_entries,
    match_repos,
    place,
    tags_at,
    uses_of,
    verdict,
)
from jarvis.core.swr import SWRCache
from jarvis.exceptions import ConfigurationError, UpstreamError
from jarvis.tools import ghcr, github

router = APIRouter(prefix="/api/projects", tags=["projects"])

logger = get_logger(__name__)

T = TypeVar("T")

BRANCH = "ultron-projects"
FILE = "projects.json"
COMMITS = 60
TAGS = 50

CACHE_TTL = 45.0
cache = SWRCache(CACHE_TTL)

_writing = asyncio.Lock()
"""Reading the list, changing it and writing it back is one step."""


# --- the stored list ---------------------------------------------------------


async def _entries(svc: Services) -> list[ProjectEntry]:
    try:
        text, _ = await github.provider.get().read_file(svc.settings.github_infra_repo, FILE, ref=BRANCH)
    except UpstreamError as exc:
        if exc.status == 404:
            return []
        raise
    return load_entries(text)


async def _change(
    svc: Services, message: str, edit: Callable[[list[ProjectEntry]], list[ProjectEntry]]
) -> list[ProjectEntry]:
    """Apply ``edit`` to the stored list and commit the result."""
    repo = svc.settings.github_infra_repo
    client = github.provider.get()
    async with _writing:
        try:
            entries = edit(await _entries(svc))
            text = dump_entries(entries)
            if await client.branch_exists(repo, BRANCH):
                await client.commit_file(repo, FILE, text, message, BRANCH)
            else:
                await client.create_orphan_branch(repo, BRANCH, FILE, text, message)
        except (ConfigurationError, UpstreamError, ValueError) as exc:
            raise upstream_http_error(exc) from exc
        cache.forget("entries")
        cache.put("entries", entries)
    return entries


def _find(entries: list[ProjectEntry], name: str) -> ProjectEntry:
    entry = next((e for e in entries if e.repo == name), None)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"There is no project named {name}.")
    return entry


async def _stored(name: str, svc: Services) -> ProjectEntry:
    try:
        return _find(await _entries(svc), name)
    except (ConfigurationError, UpstreamError, ValueError) as exc:
        raise upstream_http_error(exc) from exc


# --- reading one project -----------------------------------------------------


async def _cached(key: str, load: Callable[[dict[str, str]], Awaitable[T]], errors: dict[str, str], force: bool) -> T:
    async def fetch() -> tuple[T, dict[str, str]]:
        found: dict[str, str] = {}
        return await load(found), found

    value, found = await cache.get(key, fetch, force=force)
    errors.update(found)
    return value


async def _commits(repo: str, errors: dict[str, str]) -> tuple[list[ProjectCommit], str]:
    """The default branch, and how CI went on its newest commit."""
    raw = await attempt(f"{repo}.commits", lambda: github.provider.get().list_commits(repo, limit=COMMITS), errors)
    commits = []
    for item in first_parents(raw or []):
        title, merged = commit_title(item["message"])
        commits.append(ProjectCommit(sha=item["sha"], title=title, at=item["at"], url=item["url"], merged=merged))
    if not commits:
        return [], "none"
    checks = await attempt(f"{repo}.checks", lambda: github.provider.get().check_runs(repo, commits[0].sha), errors)
    return commits, verdict(checks or [])


def _pull(raw: dict[str, Any], checks: list[dict[str, Any]]) -> ProjectPull:
    ci = verdict(checks)
    state = "draft" if raw["draft"] else {"failed": "failed", "pending": "testing"}.get(ci, "ready")
    return ProjectPull(
        number=raw["number"],
        title=raw["title"],
        head=raw["head"],
        sha=raw["sha"],
        base_sha=raw.get("base_sha", ""),
        url=raw["url"],
        updated_at=raw.get("updated_at", ""),
        state=state,  # type: ignore[arg-type]
    )


async def _pulls(repo: str, errors: dict[str, str]) -> list[ProjectPull]:
    client = github.provider.get()
    raw = await attempt(f"{repo}.pulls", lambda: client.list_prs(repo, state="open"), errors) or []
    checks = await asyncio.gather(
        *(attempt(f"{repo}.checks", lambda sha=pr["sha"]: client.check_runs(repo, sha), errors) for pr in raw)  # type: ignore[misc]
    )
    return [_pull(pr, found or []) for pr, found in zip(raw, checks, strict=True)]


async def _builds(app: AppDelivery, errors: dict[str, str], force: bool) -> list[Build]:
    pinned = [c for c in app.components if c.git_tag]

    async def tags(image: str, found: dict[str, str]) -> list[str]:
        got = await attempt(f"ghcr.{image}", lambda: ghcr.provider.get().sha_tags(image, limit=TAGS), found)
        return [sha for sha, _ in got or []]

    published = await asyncio.gather(
        *(
            _cached(f"tags.{c.component}", lambda found, image=c.component: tags(image, found), errors, force)  # type: ignore[misc]
            for c in pinned
        )
    )
    return [
        Build(image=c.image, tags=t, running=c.running_tag, pinned=c.git_tag)
        for c, t in zip(pinned, published, strict=True)
    ]


async def _uses(app: AppDelivery, errors: dict[str, str], svc: Services) -> list[str]:
    path = f"{app.path}/kustomization.yaml"
    got = await attempt(
        f"git.{app.name}", lambda: github.provider.get().read_file(svc.settings.github_infra_repo, path), errors
    )
    return uses_of(got[0]) if got else []


async def _read(
    entry: ProjectEntry, apps: dict[str, AppDelivery], errors: dict[str, str], force: bool, svc: Services
) -> tuple[ProjectView, list[Build]]:
    app = apps.get(entry.app) if entry.app else None
    repo = entry.repo
    (commits, ci), pulls = await asyncio.gather(
        _cached(f"commits.{repo}", lambda found: _commits(repo, found), errors, force),
        _cached(f"pulls.{repo}", lambda found: _pulls(repo, found), errors, force),
    )
    # The cache keeps the originals: place() writes on what it is given.
    commits = [c.model_copy() for c in commits]
    owner = svc.settings.github_owner
    view = ProjectView(
        **entry.model_dump(),
        full_name=f"{owner}/{repo}",
        url=f"https://github.com/{owner}/{repo}",
        commits=commits,
        pulls=pulls,
    )
    builds: list[Build] = []
    if app is not None:
        builds = await _builds(app, errors, force)
        view.live_sha = place(commits, builds, ci)
        view.namespace = app.namespace or app.name
        view.health = app.health
        view.pods_ready, view.pods_desired = app.pods_ready, app.pods_desired
        view.moving = any(b.running and b.running != b.pinned for b in builds)
        if app.path:
            view.uses = await _cached(f"uses.{app.name}", lambda found: _uses(app, found, svc), errors, force)
    return view, builds


async def _apps(svc: Services, errors: dict[str, str], *, force: bool = False) -> dict[str, AppDelivery]:
    seen = await delivery.overview(include_prs=False, refresh=force, svc=svc)
    if "argocd" in seen.errors:
        errors["argocd"] = seen.errors["argocd"]
    return {app.name: app for app in seen.apps}


def _resolve(entries: list[ProjectEntry], apps: dict[str, AppDelivery]) -> list[ProjectEntry]:
    """Give a project with no app the one named after it, so an app that has just reached the cluster connects itself."""
    used = {e.app for e in entries if e.app}
    images = {a.name: [c.component for c in a.components if c.git_tag] for a in apps.values() if a.name not in used}
    found = match_repos([e.repo for e in entries if not e.app and not e.library], images)
    return [e.model_copy(update={"app": found[e.repo]}) if e.repo in found else e for e in entries]


@router.get("", response_model=ProjectsOverview)
async def overview(
    refresh: bool = Query(False, description="Wait for GitHub and GHCR instead of answering from the cache."),
    svc: Services = Depends(services),
) -> ProjectsOverview:
    """Every project with its branch, its pull requests and the version that runs."""
    errors: dict[str, str] = {}

    async def stored() -> list[ProjectEntry]:
        return await _entries(svc)

    try:
        entries = await cache.get("entries", stored, force=refresh)
    except (ConfigurationError, UpstreamError, ValueError) as exc:
        raise upstream_http_error(exc) from exc
    apps = await _apps(svc, errors) if any(not e.library for e in entries) else {}
    views = await asyncio.gather(*(_read(e, apps, errors, refresh, svc) for e in _resolve(entries, apps)))
    return ProjectsOverview(projects=[v for v, _ in views], errors=errors, refreshing=cache.refreshing)


# --- the list itself ---------------------------------------------------------


@router.get("/options", response_model=ProjectOptions)
async def options(svc: Services = Depends(services)) -> ProjectOptions:
    """Repositories that are not projects yet, each with the app it seems to run as."""
    errors: dict[str, str] = {}
    repos, entries, apps = await asyncio.gather(
        attempt("github", lambda: github.provider.get().list_repos(), errors),
        attempt("projects", lambda: _entries(svc), errors),
        _apps(svc, errors),
    )
    taken = {e.repo for e in entries or []}
    used = {e.app for e in entries or [] if e.app}
    images = {a.name: [c.component for c in a.components if c.git_tag] for a in apps.values()}
    images = {name: found for name, found in images.items() if found}
    known = [r for r in repos or [] if r["name"] != svc.settings.github_infra_repo]
    found = match_repos([r["name"] for r in known], images)
    return ProjectOptions(
        repos=[
            RepoOption(
                name=r["name"],
                private=r["private"],
                pushed_at=r["pushed_at"],
                app="" if found.get(r["name"], "") in used else found.get(r["name"], ""),
            )
            for r in known
            if r["name"] not in taken
        ],
        apps=sorted(set(images) - used),
        errors=errors,
    )


class NewProject(ProjectEntry):
    create_repo: bool = False
    """Create the repository first, private."""


@router.post("", status_code=201, response_model=list[ProjectEntry])
async def create(body: list[NewProject], svc: Services = Depends(services)) -> list[ProjectEntry]:
    """Add projects, creating the repositories that do not exist yet."""
    if not body or len(body) > 50 or len({p.repo.lower() for p in body}) != len(body):
        raise HTTPException(status_code=422, detail="Send between 1 and 50 different projects.")
    try:
        taken = {e.repo.lower() for e in await _entries(svc)}
        clash = [p.repo for p in body if p.repo.lower() in taken]
        if clash:
            raise HTTPException(status_code=409, detail=f"{clash[0]} is already a project.")
        for project in body:
            if project.create_repo:
                await github.provider.get().create_repo(project.repo)
    except UpstreamError as exc:
        if exc.status == 403:
            raise HTTPException(
                status_code=403,
                detail="Ultron's GitHub token may not create repositories. Create it on GitHub, then pick it here.",
            ) from exc
        raise upstream_http_error(exc) from exc
    except (ConfigurationError, ValueError) as exc:
        raise upstream_http_error(exc) from exc

    new = [ProjectEntry(repo=p.repo, app=p.app, library=p.library and not p.app) for p in body]

    def add(entries: list[ProjectEntry]) -> list[ProjectEntry]:
        names = {e.repo for e in new}
        return [e for e in entries if e.repo not in names] + new

    label = new[0].repo if len(new) == 1 else f"{len(new)} projects"
    await _change(svc, f"feat: add {label}", add)
    return new


@router.patch("/{name}", response_model=ProjectEntry)
async def connect(name: str, body: ProjectApp, svc: Services = Depends(services)) -> ProjectEntry:
    """Say which app a project runs as, or that it has none."""

    def edit(entries: list[ProjectEntry]) -> list[ProjectEntry]:
        entry = _find(entries, name)
        entry.app = body.app
        entry.library = entry.library and not body.app
        return entries

    message = f"feat: {name} runs as {body.app}" if body.app else f"feat: {name} has no app"
    return _find(await _change(svc, message, edit), name)


@router.delete("/{name}", status_code=204)
async def remove(name: str, svc: Services = Depends(services)) -> None:
    """Take a project off the list. Its repository and its app are not touched."""

    def edit(entries: list[ProjectEntry]) -> list[ProjectEntry]:
        gone = _find(entries, name)
        return [e for e in entries if e is not gone]

    await _change(svc, f"feat: remove {name}", edit)


# --- its pull requests -------------------------------------------------------


@router.get("/{name}/pulls/{number}", response_model=PullDetail)
async def pull(name: str, number: int, svc: Services = Depends(services)) -> PullDetail:
    """What a pull request changes, read live: this is what a merge is decided on."""
    await _stored(name, svc)
    client = github.provider.get()
    try:
        raw, files = await asyncio.gather(client.get_pr(name, number), client.pr_files(name, number))
        checks = await client.check_runs(name, raw["sha"])
    except UpstreamError as exc:
        raise upstream_http_error(exc) from exc
    return PullDetail(
        **_pull(raw, checks).model_dump(),
        body=raw["body"],
        files=[PullFile(**f) for f in files],
        checks=[PullCheck(name=c["name"], status=c["status"], conclusion=c["conclusion"]) for c in checks],
    )


class Expected(BaseModel):
    sha: str = Field(pattern=r"^[0-9a-f]{40}$")


class Outcome(BaseModel):
    message: str
    url: str = ""


@router.post("/{name}/pulls/{number}/merge", response_model=Outcome)
async def merge(name: str, number: int, body: Expected, svc: Services = Depends(services)) -> Outcome:
    """Merge a pull request, only if its newest commit is still the one that was reviewed."""
    await _stored(name, svc)
    try:
        result = await github.provider.get().merge_pr(name, number, sha=body.sha)
    except UpstreamError as exc:
        if exc.status == 409:
            raise HTTPException(status_code=409, detail="It changed since you opened it. Look at it again.") from exc
        raise upstream_http_error(exc) from exc
    if not result["merged"]:
        raise HTTPException(status_code=409, detail=result.get("message") or "GitHub did not merge it.")
    logger.info("projects.merged", project=name, number=number, sha=body.sha)
    cache.forget(f"commits.{name}", f"pulls.{name}")
    return Outcome(message=f"Merged #{number}")


# --- which version is live ---------------------------------------------------


async def _merge_when_ready(repo: str, number: int) -> dict[str, Any]:
    """GitHub works out whether a new pull request can merge for a second or two, and says 405 until then."""
    client = github.provider.get()
    for wait in (1.0, 2.0, 4.0):
        try:
            result: dict[str, Any] = await client.merge_pr(repo, number)
            return result
        except UpstreamError as exc:
            if exc.status != 405:
                raise
            await asyncio.sleep(wait)
    final: dict[str, Any] = await client.merge_pr(repo, number)
    return final


@router.post("/{name}/live", response_model=Outcome)
async def go_live(name: str, body: Expected, svc: Services = Depends(services)) -> Outcome:
    """Run the app at a commit, newer or older, by changing the version Git pins."""
    errors: dict[str, str] = {}
    try:
        apps = await _apps(svc, errors)
        entry = _find(_resolve(await _entries(svc), apps), name)
    except (ConfigurationError, UpstreamError, ValueError) as exc:
        raise upstream_http_error(exc) from exc
    app = apps.get(entry.app) if entry.app else None
    if app is None or not app.path:
        raise HTTPException(status_code=409, detail=errors.get("argocd") or f"{name} is not connected to an app.")
    view, builds = await _read(entry, {app.name: app}, errors, True, svc)
    tags = tags_at(view.commits, builds, body.sha)
    if not tags:
        raise HTTPException(status_code=409, detail="No image was published for that version.")

    repo, path = svc.settings.github_infra_repo, f"{app.path}/kustomization.yaml"
    title = next(c.title for c in view.commits if c.sha == body.sha)
    client = github.provider.get()
    branch = f"ultron/{app.name}-{body.sha[:8]}-{datetime.now(timezone.utc):%Y%m%d%H%M%S}"
    pr: dict[str, Any] = {}
    try:
        current, _ = await client.read_file(repo, path)
        text = current
        for image, tag in tags.items():
            text = replace_tag(text, image, tag)
        if text == current:
            raise HTTPException(
                status_code=409, detail="Git already pins that version. The cluster may be catching up."
            )
        await client.create_branch(repo, branch)
        await client.commit_file(repo, path, text, f"chore({app.name}): run {body.sha[:8]}", branch)
        pr = await client.open_pr(
            repo,
            head=branch,
            title=f"chore({app.name}): run {body.sha[:8]}",
            body=(
                f'Puts `{app.name}` at `{body.sha[:8]}`, "{title}", chosen on the Projects page.\n\n'
                + "\n".join(f"- `{image}` at `{tag[:8]}`" for image, tag in tags.items())
                + "\n\nThe next push to the project's default branch deploys its newest version again."
            ),
        )
        result = await _merge_when_ready(repo, pr["number"])
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except UpstreamError as exc:
        if pr:
            raise HTTPException(status_code=502, detail=f"Opened {pr['url']} but could not merge it: {exc}") from exc
        raise upstream_http_error(exc) from exc
    if not result["merged"]:
        raise HTTPException(status_code=409, detail=f"Opened {pr['url']} but GitHub did not merge it.")
    logger.info("projects.version", project=name, app=app.name, sha=body.sha, pull_request=pr["number"])
    delivery.cache.forget(f"pins.{app.name}.{app.path}")
    return Outcome(message="Git changed, the cluster follows in a few minutes", url=pr["url"])


__all__ = ["cache", "router"]
