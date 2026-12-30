"""Offline stand-in for GitHub.

The repository fixtures reproduce the shape of ``Home-Lab-Infra`` closely enough
that the deploy flow can be rehearsed end to end without a token: a real
``apps/tickup/kustomization.yaml`` with an image tag to bump, a green commit, and
a mutable branch/PR store so a run can create a branch, commit to it, open a PR
and merge it.
"""

from __future__ import annotations

from typing import Any

from jarvis.exceptions import UpstreamError

TICKUP_KUSTOMIZATION = """apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - namespace.yaml
  - backend.yaml
  - web.yaml
  - ingress.yaml
  # Encrypted with kubeseal - safe to commit; only the in-cluster controller
  # can decrypt them.
  - sealed-secret.yaml
  - ghcr-pull-secret.yaml
# CI (TickUp repo workflows) bumps newTag to the commit SHA on every push to
# main; ArgoCD picks up the commit and rolls out. Do not edit newTag by hand.
images:
  - name: ghcr.io/gmottola00/tickup-backend
    newTag: c64b4218a7e91f3d5b8c02a4e6f7d9130ab5c2e8
  - name: ghcr.io/gmottola00/tickup-web
    newTag: 4f5e74971d3a8b6c05e2f9a71c4d8e30b6a91f27
"""

TRIP_AI_KUSTOMIZATION = """apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - namespace.yaml
  - backend.yaml
  - web.yaml
  - ingress.yaml
  - sealed-secret.yaml
  - ghcr-pull-secret.yaml
images:
  - name: ghcr.io/gmottola00/trip-ai-backend
    newTag: ada2faf9b9ed076927b2c26c0a6d54a6826f3ecd
  - name: ghcr.io/gmottola00/trip-ai-web
    newTag: 438f84423e503baa36539934518e08d270dfb7cc
"""
"""The app that is fully up to date — the delivery table needs a green row to
read against the amber ones."""

_FILES: dict[tuple[str, str], str] = {
    ("Home-Lab-Infra", "apps/tickup/kustomization.yaml"): TICKUP_KUSTOMIZATION,
    ("Home-Lab-Infra", "apps/trip-ai/kustomization.yaml"): TRIP_AI_KUSTOMIZATION,
    ("Home-Lab-Infra", "bootstrap/apps/tickup.yaml"): (
        "apiVersion: argoproj.io/v1alpha1\nkind: Application\nmetadata:\n  name: tickup\n"
        "  namespace: argocd\nspec:\n  project: default\n  source:\n"
        "    repoURL: git@github.com:gmottola00/Home-Lab-Infra.git\n"
        "    targetRevision: main\n    path: apps/tickup\n"
    ),
}

_CHECKS = {
    "c92dfa1b7e4a05936c81f2d7ab4e60c9518d3f7a": [
        {"name": "build-backend", "status": "completed", "conclusion": "success", "url": ""},
        {"name": "build-web", "status": "completed", "conclusion": "success", "url": ""},
        {"name": "tests", "status": "completed", "conclusion": "success", "url": ""},
    ],
    "e17b4c9d02fa63581e7d4a0b9c25f83716ade4b0": [
        {"name": "build-backend", "status": "completed", "conclusion": "success", "url": ""},
        {"name": "tests", "status": "completed", "conclusion": "failure", "url": ""},
    ],
}


_TITLES: dict[str, list[tuple[str, str, str]]] = {
    "tickup": [
        ("e17b4c9d02fa63581e7d4a0b9c25f83716ade4b0", "Fix the reminder at midnight (#31)", "2026-08-25T17:40:00Z"),
        ("c92dfa1b7e4a05936c81f2d7ab4e60c9518d3f7a", "Show the week on the home page (#29)", "2026-08-24T10:50:00Z"),
        (
            "4f5e74971d3a8b6c05e2f9a71c4d8e30b6a91f27",
            "Keep the timer running in the background",
            "2026-08-14T09:20:00Z",
        ),
        ("c64b4218a7e91f3d5b8c02a4e6f7d9130ab5c2e8", "Fix a typo in the welcome text (#26)", "2026-08-12T09:20:00Z"),
        ("1111111111111111111111111111111111111111", "Tidy the settings page (#25)", "2026-08-06T09:20:00Z"),
        ("2222222222222222222222222222222222222222", "Faster first load", "2026-07-30T09:20:00Z"),
        ("3333333333333333333333333333333333333333", "Update the libraries (#22)", "2026-07-21T09:20:00Z"),
        ("4444444444444444444444444444444444444444", "Clearer error messages (#21)", "2026-07-15T09:20:00Z"),
        ("5555555555555555555555555555555555555555", "First version", "2026-07-01T09:20:00Z"),
    ],
    "trip-ai": [
        ("438f84423e503baa36539934518e08d270dfb7cc", "Pick the dates on a calendar (#12)", "2026-07-14T16:00:00Z"),
        ("ada2faf9b9ed076927b2c26c0a6d54a6826f3ecd", "Remember the last trip", "2026-07-13T16:00:00Z"),
        ("6666666666666666666666666666666666666666", "First version", "2026-07-02T16:00:00Z"),
    ],
    "Quaerium": [
        ("7777777777777777777777777777777777777777", "Release 0.4.1 (#41)", "2026-08-20T10:00:00Z"),
        ("8888888888888888888888888888888888888888", "Resume a run after a restart (#40)", "2026-08-18T10:00:00Z"),
        ("9999999999999999999999999999999999999999", "Audit every tool call", "2026-08-11T10:00:00Z"),
    ],
    "Vigil": [("abababababababababababababababababababab", "Initial commit", "2026-07-05T10:00:00Z")],
}

_PASSED = [{"name": "tests", "status": "completed", "conclusion": "success", "url": ""}]
_RUNNING = [{"name": "tests", "status": "in_progress", "conclusion": "", "url": ""}]
_CHECKS["aa" * 20] = _PASSED
_CHECKS["bb" * 20] = _RUNNING


def _project_pr(repo: str, number: int, title: str, sha: str, base_sha: str, body: str) -> dict[str, Any]:
    return {
        "number": number,
        "title": title,
        "state": "open",
        "head": f"ultron/{number}",
        "base": "main",
        "draft": False,
        "url": f"https://github.com/gmottola00/{repo}/pull/{number}",
        "sha": sha,
        "base_sha": base_sha,
        "updated_at": "2026-08-25T18:10:00Z",
        "body": body,
        "_repo": repo,
    }


class FakeGitHubClient:
    """An in-memory GitHub. Mutations persist for the lifetime of the process."""

    owner = "gmottola00"

    def __init__(self) -> None:
        self._files = dict(_FILES)
        self._branches: dict[str, dict[str, str]] = {}
        self._prs: list[dict[str, Any]] = [
            {
                "number": 12,
                "title": "chore(tickup): bump web to c92dfa1b",
                "state": "open",
                "head": "jarvis/bump-tickup-c92dfa1b",
                "base": "main",
                "draft": False,
                "url": "https://github.com/gmottola00/Home-Lab-Infra/pull/12",
                "sha": "9f8e7d6c5b4a",
                "_repo": "Home-Lab-Infra",
            },
            _project_pr(
                "tickup",
                33,
                "Dark mode for the calendar",
                "aa" * 20,
                "e17b4c9d02fa63581e7d4a0b9c25f83716ade4b0",
                "The calendar follows the phone's theme. Past days have more contrast, they were hard to read on black.",
            ),
            _project_pr(
                "tickup",
                34,
                "Export the month as a CSV file",
                "bb" * 20,
                "c92dfa1b7e4a05936c81f2d7ab4e60c9518d3f7a",
                "Adds a button on the reports page.",
            ),
        ]
        self._commits: dict[str, list[dict[str, Any]]] = {
            repo: [
                {
                    "sha": sha,
                    "message": message,
                    "at": at,
                    "url": f"https://github.com/gmottola00/{repo}/commit/{sha}",
                    "parents": [rows[i + 1][0]] if i + 1 < len(rows) else [],
                }
                for i, (sha, message, at) in enumerate(rows)
            ]
            for repo, rows in _TITLES.items()
        }
        self._next_pr = 13

    @staticmethod
    def _name(repo: str) -> str:
        return repo.split("/")[-1]

    async def default_branch(self, repo: str) -> str:
        return "main"

    async def read_file(self, repo: str, path: str, *, ref: str | None = None) -> tuple[str, str]:
        key = (self._name(repo), path)
        if ref and ref != "main" and ref not in self._branches:
            raise UpstreamError("github", f"No commit found for the ref {ref}", status=404)
        if ref and ref in self._branches and path in self._branches[ref]:
            return self._branches[ref][path], "branchsha"
        if key not in self._files:
            raise UpstreamError("github", f"Not Found: {path}", status=404)
        return self._files[key], "a1b2c3d4"

    async def list_prs(self, repo: str, *, state: str = "open") -> list[dict[str, Any]]:
        name = self._name(repo)
        return [pr for pr in self._prs if pr["_repo"] == name and (state == "all" or pr["state"] == state)]

    async def get_pr(self, repo: str, number: int) -> dict[str, Any]:
        for pr in await self.list_prs(repo, state="all"):
            if pr["number"] == number:
                return {"body": "", **pr}
        raise UpstreamError("github", f"pull request #{number} not found", status=404)

    async def pr_files(self, repo: str, number: int) -> list[dict[str, Any]]:
        await self.get_pr(repo, number)
        return [
            {"path": "web/src/Calendar.tsx", "additions": 52, "deletions": 9},
            {"path": "web/src/theme.css", "additions": 21, "deletions": 3},
            {"path": "web/test/calendar.test.ts", "additions": 34, "deletions": 0},
        ]

    async def list_repos(self) -> list[dict[str, Any]]:
        return [
            {"name": name, "private": name != "Quaerium", "pushed_at": rows[0]["at"] if rows else ""}
            for name, rows in self._commits.items()
        ]

    async def list_commits(self, repo: str, *, limit: int = 30) -> list[dict[str, Any]]:
        if self._name(repo) not in self._commits:
            raise UpstreamError("github", f"Not Found: {repo}", status=404)
        return self._commits[self._name(repo)][:limit]

    async def list_files(self, repo: str, *, ref: str | None = None) -> tuple[list[str], bool]:
        name = self._name(repo)
        return sorted(path for held, path in self._files if held == name), False

    async def branch_exists(self, repo: str, branch: str) -> bool:
        return branch == "main" or branch in self._branches

    async def check_runs(self, repo: str, ref: str) -> list[dict[str, Any]]:
        return list(_CHECKS.get(ref, []))

    async def commit_is_green(self, repo: str, sha: str) -> bool:
        runs = _CHECKS.get(sha, [])
        return bool(runs) and all(r["conclusion"] == "success" for r in runs)

    async def create_branch(self, repo: str, branch: str, *, from_ref: str | None = None) -> str:
        self._branches[branch] = {}
        return "5156b7f3a1c2d4e6f8091a2b3c4d5e6f70819a2b"

    async def create_orphan_branch(self, repo: str, branch: str, path: str, content: str, message: str) -> str:
        self._branches[branch] = {path: content}
        return "0a1b2c3d4e5f60718293a4b5c6d7e8f901234567"

    async def create_repo(self, name: str) -> dict[str, Any]:
        if name in self._commits:
            raise UpstreamError("github", "name already exists on this account", status=422)
        self._commits[name] = [{"sha": "cd" * 20, "message": "Initial commit", "at": "", "url": "", "parents": []}]
        return {"name": name, "url": f"https://github.com/{self.owner}/{name}"}

    async def commit_file(self, repo: str, path: str, content: str, message: str, branch: str) -> str:
        self._branches.setdefault(branch, {})[path] = content
        return "9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c"

    async def open_pr(self, repo: str, *, head: str, title: str, body: str, base: str | None = None) -> dict[str, Any]:
        number = self._next_pr
        self._next_pr += 1
        pr = {
            "number": number,
            "title": title,
            "state": "open",
            "head": head,
            "base": base or "main",
            "draft": False,
            "url": f"https://github.com/{self.owner}/{self._name(repo)}/pull/{number}",
            "sha": "9f8e7d6c5b4a",
            "_repo": self._name(repo),
        }
        self._prs.append(pr)
        return {"number": number, "url": pr["url"], "base": pr["base"]}

    async def merge_pr(
        self, repo: str, number: int, *, method: str = "squash", sha: str | None = None
    ) -> dict[str, Any]:
        for pr in self._prs:
            if pr["number"] == number and pr["_repo"] == self._name(repo):
                if sha and sha != pr["sha"]:
                    raise UpstreamError("github", "Head branch was modified", status=409)
                rows = self._commits.get(self._name(repo))
                if rows is not None:
                    merged = {**rows[0], "sha": pr["sha"], "message": f"{pr['title']} (#{number})"}
                    rows.insert(0, {**merged, "parents": [rows[0]["sha"]]})
                pr["state"] = "closed"
                # A merge lands the branch's files on main.
                for path, content in self._branches.get(pr["head"], {}).items():
                    self._files[(self._name(repo), path)] = content
                return {"merged": True, "sha": "0a1b2c3d4e5f", "message": "Pull Request successfully merged"}
        raise UpstreamError("github", f"pull request #{number} not found", status=404)

    async def aclose(self) -> None:
        return None


__all__ = ["FakeGitHubClient", "TICKUP_KUSTOMIZATION"]
