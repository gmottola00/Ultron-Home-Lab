"""GitHub REST client.

This is the only capability that writes anything, and everything it writes is a
commit or a pull request. That is the whole safety argument of Jarvis: the agent
has no path to the cluster except through Git, so every action it takes shows up
as a diff someone can read and revert.
"""

from __future__ import annotations

import base64
from typing import Any

import httpx
from quaerium.agents import get_logger

from jarvis.core.etag import ConditionalGet
from jarvis.exceptions import UpstreamError
from jarvis.settings import Settings

logger = get_logger(__name__)


class GitHubClient:
    """Async client for the GitHub REST API.

    Args:
        settings: Supplies ``github_token`` and the default ``github_owner``.
    """

    def __init__(self, settings: Settings) -> None:
        if not settings.github_token:
            raise UpstreamError("github", "a token is required")
        self.owner = settings.github_owner
        self._client = httpx.AsyncClient(
            base_url=settings.github_api_url.rstrip("/"),
            headers={
                "Authorization": f"Bearer {settings.github_token.get_secret_value()}",
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
            timeout=httpx.Timeout(30.0),
        )
        self._conditional = ConditionalGet(self._client)

    async def _request(self, method: str, path: str, **kwargs: Any) -> Any:
        try:
            if method == "GET":
                response = await self._conditional.get(path, **kwargs)
            else:
                response = await self._client.request(method, path, **kwargs)
        except httpx.HTTPError as exc:
            raise UpstreamError("github", f"{method} {path} failed: {exc}") from exc
        if response.status_code >= 400:
            detail = response.json().get("message", response.text[:200]) if response.content else response.reason_phrase
            raise UpstreamError("github", f"{method} {path}: {detail}", status=response.status_code)
        return response.json() if response.content else {}

    def _repo_path(self, repo: str) -> str:
        """Accept either ``name`` or ``owner/name`` and return ``/repos/owner/name``."""
        return f"/repos/{repo}" if "/" in repo else f"/repos/{self.owner}/{repo}"

    # --- reads --------------------------------------------------------------

    async def default_branch(self, repo: str) -> str:
        payload = await self._request("GET", self._repo_path(repo))
        return str(payload.get("default_branch", "main"))

    async def read_file(self, repo: str, path: str, *, ref: str | None = None) -> tuple[str, str]:
        """Return a file's decoded text and its blob SHA."""
        payload = await self._request(
            "GET", f"{self._repo_path(repo)}/contents/{path}", params={"ref": ref} if ref else None
        )
        if isinstance(payload, list):
            raise UpstreamError("github", f"{path} is a directory, not a file")
        content = base64.b64decode(payload.get("content", "")).decode("utf-8", errors="replace")
        return content, str(payload.get("sha", ""))

    async def list_prs(self, repo: str, *, state: str = "open") -> list[dict[str, Any]]:
        payload = await self._request("GET", f"{self._repo_path(repo)}/pulls", params={"state": state, "per_page": 30})
        return [self._pr(pr) for pr in payload]

    @staticmethod
    def _pr(pr: dict[str, Any]) -> dict[str, Any]:
        return {
            "number": pr["number"],
            "title": pr["title"],
            "state": pr["state"],
            "head": pr["head"]["ref"],
            "base": pr["base"]["ref"],
            "draft": pr.get("draft", False),
            "url": pr["html_url"],
            "sha": pr["head"]["sha"],
            "base_sha": pr["base"].get("sha", ""),
            "updated_at": pr.get("updated_at") or "",
        }

    async def get_pr(self, repo: str, number: int) -> dict[str, Any]:
        """One pull request, with its description."""
        payload = await self._request("GET", f"{self._repo_path(repo)}/pulls/{number}")
        return {**self._pr(payload), "body": payload.get("body") or ""}

    async def pr_files(self, repo: str, number: int) -> list[dict[str, Any]]:
        """The files a pull request changes, up to 100."""
        payload = await self._request("GET", f"{self._repo_path(repo)}/pulls/{number}/files", params={"per_page": 100})
        return [{"path": f["filename"], "additions": f["additions"], "deletions": f["deletions"]} for f in payload]

    async def list_repos(self) -> list[dict[str, Any]]:
        """The user's own repositories the token can see, last pushed first, without archived ones."""
        payload = await self._request(
            "GET", "/user/repos", params={"affiliation": "owner", "sort": "pushed", "per_page": 100}
        )
        return [
            {"name": r["name"], "private": r["private"], "pushed_at": r.get("pushed_at") or ""}
            for r in payload
            if not r.get("archived") and r["owner"]["login"].lower() == self.owner.lower()
        ]

    async def list_commits(self, repo: str, *, limit: int = 30) -> list[dict[str, Any]]:
        """Commits reachable from the default branch, newest first. An empty repository has none."""
        try:
            payload = await self._request("GET", f"{self._repo_path(repo)}/commits", params={"per_page": limit})
        except UpstreamError as exc:
            if exc.status == 409:
                return []
            raise
        return [
            {
                "sha": c["sha"],
                "message": c["commit"]["message"],
                "at": (c["commit"].get("committer") or {}).get("date", ""),
                "url": c["html_url"],
                "parents": [p["sha"] for p in c.get("parents", [])],
            }
            for c in payload
        ]

    async def list_files(self, repo: str, *, ref: str | None = None) -> tuple[list[str], bool]:
        """Every file path at a ref, and whether GitHub cut the list short."""
        at = ref or await self.default_branch(repo)
        payload = await self._request("GET", f"{self._repo_path(repo)}/git/trees/{at}", params={"recursive": "1"})
        paths = [entry["path"] for entry in payload.get("tree", []) if entry["type"] == "blob"]
        return paths, bool(payload.get("truncated"))

    async def branch_exists(self, repo: str, branch: str) -> bool:
        try:
            await self._request("GET", f"{self._repo_path(repo)}/git/ref/heads/{branch}")
        except UpstreamError as exc:
            if exc.status == 404:
                return False
            raise
        return True

    async def check_runs(self, repo: str, ref: str) -> list[dict[str, Any]]:
        """Return CI check runs for a commit, branch or tag."""
        payload = await self._request("GET", f"{self._repo_path(repo)}/commits/{ref}/check-runs")
        return [
            {
                "name": run["name"],
                "status": run["status"],
                "conclusion": run.get("conclusion") or "",
                "url": run.get("html_url", ""),
            }
            for run in payload.get("check_runs", [])
        ]

    async def commit_is_green(self, repo: str, sha: str) -> bool:
        """Whether every completed check on a commit succeeded, and none is pending."""
        runs = await self.check_runs(repo, sha)
        if not runs:
            return False
        return all(r["status"] == "completed" and r["conclusion"] in ("success", "neutral", "skipped") for r in runs)

    # --- writes -------------------------------------------------------------

    async def create_branch(self, repo: str, branch: str, *, from_ref: str | None = None) -> str:
        """Create a branch off ``from_ref`` (default branch when omitted)."""
        base = from_ref or await self.default_branch(repo)
        ref = await self._request("GET", f"{self._repo_path(repo)}/git/ref/heads/{base}")
        sha = ref["object"]["sha"]
        await self._request(
            "POST", f"{self._repo_path(repo)}/git/refs", json={"ref": f"refs/heads/{branch}", "sha": sha}
        )
        return str(sha)

    async def create_orphan_branch(self, repo: str, branch: str, path: str, content: str, message: str) -> str:
        """Create a branch with no history and one file: a place for data that is not code."""
        root = self._repo_path(repo)
        tree = await self._request(
            "POST",
            f"{root}/git/trees",
            json={"tree": [{"path": path, "mode": "100644", "type": "blob", "content": content}]},
        )
        commit = await self._request(
            "POST", f"{root}/git/commits", json={"message": message, "tree": tree["sha"], "parents": []}
        )
        await self._request("POST", f"{root}/git/refs", json={"ref": f"refs/heads/{branch}", "sha": commit["sha"]})
        return str(commit["sha"])

    async def create_repo(self, name: str) -> dict[str, Any]:
        """Create a private repository with a first commit, so it has a default branch."""
        payload = await self._request("POST", "/user/repos", json={"name": name, "private": True, "auto_init": True})
        return {"name": payload["name"], "url": payload["html_url"]}

    async def commit_file(self, repo: str, path: str, content: str, message: str, branch: str) -> str:
        """Create or update a file on a branch. Returns the commit SHA."""
        body: dict[str, Any] = {
            "message": message,
            "content": base64.b64encode(content.encode("utf-8")).decode("ascii"),
            "branch": branch,
        }
        try:
            _, sha = await self.read_file(repo, path, ref=branch)
            body["sha"] = sha
        except UpstreamError as exc:
            if exc.status != 404:
                raise

        payload = await self._request("PUT", f"{self._repo_path(repo)}/contents/{path}", json=body)
        return str(payload.get("commit", {}).get("sha", ""))

    async def open_pr(self, repo: str, *, head: str, title: str, body: str, base: str | None = None) -> dict[str, Any]:
        target = base or await self.default_branch(repo)
        payload = await self._request(
            "POST",
            f"{self._repo_path(repo)}/pulls",
            json={"title": title, "body": body, "head": head, "base": target},
        )
        return {"number": payload["number"], "url": payload["html_url"], "base": target}

    async def merge_pr(
        self, repo: str, number: int, *, method: str = "squash", sha: str | None = None
    ) -> dict[str, Any]:
        """Merge a pull request. With ``sha``, only while that is still its newest commit (409 otherwise)."""
        body = {"merge_method": method, **({"sha": sha} if sha else {})}
        payload = await self._request("PUT", f"{self._repo_path(repo)}/pulls/{number}/merge", json=body)
        return {
            "merged": payload.get("merged", False),
            "sha": payload.get("sha", ""),
            "message": payload.get("message", ""),
        }

    async def aclose(self) -> None:
        await self._client.aclose()


__all__ = ["GitHubClient"]
