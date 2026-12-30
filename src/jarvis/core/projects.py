"""Projects: a GitHub repository tied to the app it becomes in the cluster.

A project adds one fact nobody else records, which repository belongs to which
app. Everything else on the page is read from where it already lives: commits
and pull requests from GitHub, builds from GHCR, the running version from the
cluster.

This module is the part with no I/O: the models, the file the list is kept in,
and the reading of a line of commits against what is built and what runs.
"""

from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Any, Iterable, Literal, Mapping, Sequence

from pydantic import BaseModel, Field, ValidationError

from jarvis.core.console import _now

NAME = r"^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$"
"""What GitHub allows as a repository name, and so as a project's."""


class ProjectApp(BaseModel):
    app: str = Field(default="", pattern=r"^([a-z0-9]([a-z0-9-]*[a-z0-9])?)?$", max_length=63)
    """The ArgoCD application a project runs as; empty while there is none."""


class ProjectEntry(ProjectApp):
    """One line of the list: all that is stored."""

    repo: str = Field(pattern=NAME)
    """Repository name, without the owner. It is also the project's name."""

    library: bool = False
    """Nothing to run: a missing app is not something to fix."""


CommitState = Literal["live", "waiting", "building", "failed"]


class ProjectCommit(BaseModel):
    sha: str
    title: str
    at: str = ""
    url: str = ""
    merged: bool = False
    """It came in through a pull request."""

    built: bool = False
    """An image of it was published, so the cluster can run it."""

    state: CommitState = "live"
    """``live``: running, or older than what runs, or with nothing to deploy.
    ``waiting``: built and not running. ``building`` and ``failed``: no image yet."""


PullState = Literal["ready", "testing", "failed", "draft"]


class ProjectPull(BaseModel):
    number: int
    title: str
    head: str = ""
    sha: str = ""
    base_sha: str = ""
    url: str = ""
    updated_at: str = ""
    state: PullState = "ready"


class ProjectView(ProjectEntry):
    full_name: str = ""
    url: str = ""
    commits: list[ProjectCommit] = Field(default_factory=list)
    """The default branch, newest first, pull requests as one commit each."""

    live_sha: str = ""
    """The newest commit with nothing left to deploy. Empty when it cannot be told."""

    pulls: list[ProjectPull] = Field(default_factory=list)
    namespace: str = ""
    health: str = ""
    pods_ready: int = 0
    pods_desired: int = 0
    moving: bool = False
    """Git pins one version and the cluster still runs another."""

    uses: list[str] = Field(default_factory=list)
    """Shared services the app is wired to, read from its kustomization."""


class ProjectsOverview(BaseModel):
    projects: list[ProjectView] = Field(default_factory=list)
    errors: dict[str, str] = Field(default_factory=dict)
    refreshing: bool = False
    fetched_at: datetime = Field(default_factory=_now)


class RepoOption(BaseModel):
    name: str
    private: bool = False
    pushed_at: str = ""
    app: str = ""
    """The app that runs images built from it, when the names say so."""


class ProjectOptions(BaseModel):
    """What a new project can be made of."""

    repos: list[RepoOption] = Field(default_factory=list)
    apps: list[str] = Field(default_factory=list)
    errors: dict[str, str] = Field(default_factory=dict)


class PullFile(BaseModel):
    path: str
    additions: int = 0
    deletions: int = 0


class PullCheck(BaseModel):
    name: str
    status: str = ""
    conclusion: str = ""


class PullDetail(ProjectPull):
    body: str = ""
    files: list[PullFile] = Field(default_factory=list)
    checks: list[PullCheck] = Field(default_factory=list)


# --- the stored list ---------------------------------------------------------


def load_entries(text: str) -> list[ProjectEntry]:
    """Read the stored list.

    Raises:
        ValueError: The file is not a list this version understands. Better than
            reading it as empty and writing the empty list back over it.
    """
    try:
        return [ProjectEntry.model_validate(item) for item in json.loads(text)["projects"]]
    except (KeyError, TypeError, ValidationError, json.JSONDecodeError) as exc:
        raise ValueError(f"the stored project list cannot be read: {exc}") from exc


def dump_entries(entries: Iterable[ProjectEntry]) -> str:
    return json.dumps({"projects": [entry.model_dump() for entry in entries]}, indent=2) + "\n"


# --- names -------------------------------------------------------------------


def match_repos(repos: Iterable[str], images: Mapping[str, Sequence[str]]) -> dict[str, str]:
    """Pair repositories with apps by the lab's convention: ``<repo>-<component>``.

    ``images`` maps an app to the short names of its images. The longest
    repository name wins, so ``trip-ai-web`` belongs to ``trip-ai``, not ``trip``.
    """
    by_length = sorted(repos, key=len, reverse=True)
    out: dict[str, str] = {}
    for app, names in images.items():
        for name in names:
            owner = next((r for r in by_length if name == r.lower() or name.startswith(f"{r.lower()}-")), None)
            if owner is not None:
                out.setdefault(owner, app)
                break
    return out


_USES = (("Database", "db-sealed-secret"), ("Notifications", "notify-sealed-secret"), ("Models", "litellm"))


def uses_of(kustomization: str) -> list[str]:
    """Which shared services an app is wired to, from its kustomization. Comments do not count."""
    code = "\n".join(re.sub(r"(^|\s)#.*$", "", line) for line in kustomization.splitlines()).lower()
    return [name for name, mark in _USES if mark in code]


# --- commits against builds --------------------------------------------------


def first_parents(commits: Sequence[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """Follow a branch from its tip through first parents only.

    GitHub lists every reachable commit, including the ones inside a merged pull
    request; the branch itself is the chain of first parents.
    """
    by_sha = {c["sha"]: c for c in commits}
    out: list[Mapping[str, Any]] = []
    current = commits[0] if commits else None
    while current is not None:
        out.append(current)
        parents = current.get("parents") or []
        current = by_sha.get(parents[0]) if parents else None
    return out


_MERGE = re.compile(r"^Merge pull request #\d+ from ")
_SQUASH = re.compile(r"\s*\(#\d+\)$")


def commit_title(message: str) -> tuple[str, bool]:
    """A readable title, and whether the commit came from a pull request."""
    lines = [line.strip() for line in message.splitlines() if line.strip()]
    if not lines:
        return "(no message)", False
    if _MERGE.match(lines[0]):
        return (lines[1] if len(lines) > 1 else lines[0]), True
    title = _SQUASH.sub("", lines[0])
    return title, title != lines[0]


class Build(BaseModel):
    """One image of the app: the versions published, and the one that runs."""

    image: str
    tags: list[str] = Field(default_factory=list)
    running: str = ""
    pinned: str = ""


def place(commits: list[ProjectCommit], builds: Sequence[Build], tip_checks: str) -> str:
    """Set each commit's ``built`` and ``state``, and return the live one's sha.

    An app can have several images, each built only when its own files change, so
    "is this commit live?" means: does any image have a build this new that is
    not running? A commit that built nothing has nothing to wait for.

    Args:
        commits: Newest first. Changed in place.
        builds: The app's images.
        tip_checks: CI on the newest commit: ``pending``, ``failed``, or anything else.
    """
    at = {c.sha: i for i, c in enumerate(commits)}
    published = {i for b in builds for t in b.tags if (i := at.get(t)) is not None}
    for i in published:
        commits[i].built = True

    known = [b for b in builds if b.running]
    if not known:
        return ""
    waiting: set[int] = set()
    for build in known:
        running = at.get(build.running, len(commits))
        waiting |= {i for t in build.tags if (i := at.get(t)) is not None and i < running}

    first_built = min(published, default=len(commits))
    live = max(waiting) + 1 if waiting else 0
    if tip_checks in ("pending", "failed"):
        live = max(live, first_built)
        for commit in commits[:first_built]:
            commit.state = "building" if tip_checks == "pending" else "failed"
    for i, commit in enumerate(commits[:live]):
        if i >= first_built:
            commit.state = "waiting"
    return commits[live].sha if live < len(commits) else ""


def tags_at(commits: Sequence[ProjectCommit], builds: Sequence[Build], sha: str) -> dict[str, str]:
    """The tag each image has to run for the app to be at ``sha``: its newest build that is not newer.

    Images with no build that old are left out, and so keep the version they have.
    """
    at = {c.sha: i for i, c in enumerate(commits)}
    if sha not in at:
        return {}
    out: dict[str, str] = {}
    for build in builds:
        found = sorted((i, t) for t in build.tags if (i := at.get(t)) is not None and i >= at[sha])
        if found:
            out[build.image] = found[0][1]
    return out


def verdict(checks: Sequence[Mapping[str, Any]]) -> str:
    """CI on one commit in a word: ``none``, ``pending``, ``failed`` or ``passed``."""
    if not checks:
        return "none"
    if any(c["status"] == "completed" and c["conclusion"] not in ("success", "neutral", "skipped") for c in checks):
        return "failed"
    return "passed" if all(c["status"] == "completed" for c in checks) else "pending"


__all__ = [
    "Build",
    "ProjectApp",
    "ProjectCommit",
    "ProjectEntry",
    "ProjectOptions",
    "ProjectPull",
    "ProjectView",
    "ProjectsOverview",
    "PullCheck",
    "PullDetail",
    "PullFile",
    "RepoOption",
    "commit_title",
    "dump_entries",
    "first_parents",
    "load_entries",
    "match_repos",
    "place",
    "tags_at",
    "uses_of",
    "verdict",
]
