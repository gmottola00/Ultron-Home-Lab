"""Projects, the part with no I/O: names, titles, and commits against builds."""

from __future__ import annotations

import pytest

from jarvis.core.projects import (
    Build,
    ProjectCommit,
    ProjectEntry,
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


def line(*shas: str) -> list[ProjectCommit]:
    return [ProjectCommit(sha=sha, title=sha) for sha in shas]


def states(commits: list[ProjectCommit]) -> list[str]:
    return [c.state for c in commits]


class TestPlace:
    def test_everything_runs(self) -> None:
        commits = line("c", "b", "a")
        assert place(commits, [Build(image="web", tags=["c", "a"], running="c")], "passed") == "c"
        assert states(commits) == ["live", "live", "live"]
        assert [c.built for c in commits] == [True, False, True]

    def test_a_newer_build_waits(self) -> None:
        commits = line("c", "b", "a")
        assert place(commits, [Build(image="web", tags=["c", "b", "a"], running="a")], "passed") == "a"
        assert states(commits) == ["waiting", "waiting", "live"]

    def test_images_built_by_different_commits_are_all_live(self) -> None:
        """Path filters build only what changed: the backend is not behind because the web moved."""
        commits = line("c", "b", "a")
        builds = [Build(image="web", tags=["c", "a"], running="c"), Build(image="api", tags=["b", "a"], running="b")]
        assert place(commits, builds, "passed") == "c"

    def test_one_image_held_back_holds_the_app(self) -> None:
        commits = line("c", "b", "a")
        builds = [Build(image="web", tags=["c"], running="c"), Build(image="api", tags=["b", "a"], running="a")]
        assert place(commits, builds, "passed") == "a"

    def test_a_commit_that_builds_nothing_waits_for_nothing(self) -> None:
        commits = line("docs", "a")
        assert place(commits, [Build(image="web", tags=["a"], running="a")], "passed") == "docs"

    @pytest.mark.parametrize(("ci", "state"), [("pending", "building"), ("failed", "failed")])
    def test_a_tip_with_no_image_yet(self, ci: str, state: str) -> None:
        commits = line("c", "b", "a")
        assert place(commits, [Build(image="web", tags=["b", "a"], running="b")], ci) == "b"
        assert states(commits) == [state, "live", "live"]

    def test_nothing_known_about_what_runs(self) -> None:
        assert place(line("a"), [Build(image="web", tags=["a"])], "passed") == ""

    def test_running_something_older_than_the_list(self) -> None:
        commits = line("c", "b")
        assert place(commits, [Build(image="web", tags=["c", "b", "a"], running="a")], "passed") == ""
        assert states(commits) == ["waiting", "waiting"]


def test_tags_at_takes_each_image_as_it_was() -> None:
    commits = line("d", "c", "b", "a")
    builds = [Build(image="web", tags=["d", "b"]), Build(image="api", tags=["c", "a"]), Build(image="job", tags=["d"])]
    assert tags_at(commits, builds, "b") == {"web": "b", "api": "a"}
    assert tags_at(commits, builds, "unknown") == {}


def test_first_parents_leaves_out_what_a_merge_brought_in() -> None:
    commits = [
        {"sha": "m", "parents": ["b", "x"]},
        {"sha": "x", "parents": ["a"]},
        {"sha": "b", "parents": ["a"]},
        {"sha": "a", "parents": []},
    ]
    assert [c["sha"] for c in first_parents(commits)] == ["m", "b", "a"]
    assert first_parents([]) == []


@pytest.mark.parametrize(
    ("message", "expected"),
    [
        ("Merge pull request #16 from me/topic\n\nfeat: a face", ("feat: a face", True)),
        ("Faster load (#3)\n\n* one", ("Faster load", True)),
        ("Fix a typo", ("Fix a typo", False)),
        ("", ("(no message)", False)),
    ],
)
def test_commit_title(message: str, expected: tuple[str, bool]) -> None:
    assert commit_title(message) == expected


def test_match_repos_by_name() -> None:
    images = {
        "trip-ai": ["trip-ai-web"],
        "tickup": ["tickup-backend"],
        "jarvis": ["jarvis-web"],
        "north": ["north-api"],
    }
    assert match_repos(["TickUp", "trip", "trip-ai", "Ultron", "north"], images) == {
        "TickUp": "tickup",
        "trip-ai": "trip-ai",
        "north": "north",
    }


def test_uses_ignores_comments() -> None:
    text = "resources:\n  # - db-sealed-secret.yaml\n  - notify-sealed-secret.yaml # litellm\n"
    assert uses_of(text) == ["Notifications"]


def test_the_stored_list_round_trips_and_refuses_what_it_cannot_read() -> None:
    entries = [ProjectEntry(repo="TickUp", app="tickup"), ProjectEntry(repo="Quaerium", library=True)]
    assert load_entries(dump_entries(entries)) == entries
    for text in ("", "[]", '{"projects": [{"repo": "../x"}]}'):
        with pytest.raises(ValueError):
            load_entries(text)


def test_verdict() -> None:
    done = {"status": "completed", "conclusion": "success"}
    assert verdict([]) == "none"
    assert verdict([done]) == "passed"
    assert verdict([done, {"status": "in_progress", "conclusion": ""}]) == "pending"
    assert (
        verdict([{"status": "completed", "conclusion": "failure"}, {"status": "queued", "conclusion": ""}]) == "failed"
    )
