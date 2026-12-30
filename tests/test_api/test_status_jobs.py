"""A failed Job pod is a problem only until a later one does the work."""

from __future__ import annotations

from datetime import UTC, datetime

import pytest

from jarvis.api.routers.status import _made_good
from jarvis.core.console import PodDetail


def _pod(phase: str, minute: int, owner: str = "Job/pg-backup-29976600", namespace: str = "databases") -> PodDetail:
    created = datetime(2026, 12, 30, 3, minute, tzinfo=UTC)
    return PodDetail(namespace=namespace, name=f"p{minute}", phase=phase, owner=owner, created_at=created)


FAILED = _pod("Failed", 10)


@pytest.mark.parametrize(
    ("other", "made_good"),
    [
        (_pod("Succeeded", 12), True),  # the retry
        (_pod("Succeeded", 50, owner="Job/pg-backup-29978040"), True),  # the next scheduled run
        (_pod("Succeeded", 5, owner="Job/pg-backup-29975160"), False),  # an earlier run says nothing
        (_pod("Running", 12), False),
        (_pod("Failed", 12), False),
        (_pod("Succeeded", 12, owner="Job/other-29976600"), False),
        (_pod("Succeeded", 12, namespace="elsewhere"), False),
    ],
)
def test_a_later_success_makes_a_failed_attempt_good(other: PodDetail, made_good: bool) -> None:
    assert _made_good(FAILED, [FAILED, other]) is made_good


def test_only_jobs_are_forgiven() -> None:
    dead = _pod("Failed", 10, owner="ReplicaSet/web-abc")
    assert not _made_good(dead, [dead, _pod("Succeeded", 12, owner="ReplicaSet/web-abc")])
