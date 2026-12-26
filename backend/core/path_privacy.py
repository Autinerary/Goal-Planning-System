"""Strip other people's details from a plan before it leaves the server.

A stored plan (user_paths.payload) keeps the Pattern Recognition result it
was built with. That result lists the people the plan was matched against:
`similar_users` (each one's account id, conditions, a goals summary, success
rate and match score) and `retrieved_user_ids`. On 8 Oct 2026, 81 of 95
stored plans held 487 such entries. They were returned to the plan's owner,
to their connected friends and in data exports.

`without_other_people` removes the two lists and old retrieval-based claims.
Retrieval is neither consent nor proof of an outcome. Since STEP 68 `other_people`
takes the two lists out for public.plan_matches, which only the server reads
(api/routes/onboarding.py, _save_path), and plans saved before were moved
there by STEP 68 itself.

core/path_privacy.py here and frontend/lib/pathPrivacy.ts in the app do the
same thing; tests on both sides use the same example.
"""
from __future__ import annotations

import copy
from typing import Any

# Keys in the pattern_recognition result that hold other people's data.
OTHER_PEOPLE_KEYS = ("similar_users", "retrieved_user_ids")
EXPLORER_NOTE = "Try another approach to your next step. This plan does not show what worked for other people."


def _needs_filter(response: Any) -> bool:
    if not isinstance(response, dict) or response.get('agentId') != 'pattern_recognition':
        return False
    result = response.get('result')
    return isinstance(result, dict) and (
        _holds_other_people(response) or result.get('explanation') != EXPLORER_NOTE or
        any(k in result for k in ('similar_users_count', 'summary', 'insight')) or bool(result.get('patterns')))


def without_other_people(payload: Any) -> Any:
    """A copy of a plan without other people's details. Anything that is not
    a plan (None, a list, a string) comes back unchanged."""
    if not isinstance(payload, dict):
        return payload
    responses = payload.get("agentResponses")
    if not isinstance(responses, list) or not any(_needs_filter(r) for r in responses):
        return payload
    clean = copy.deepcopy(payload)
    for response in clean["agentResponses"]:
        if _needs_filter(response):
            result = response["result"]
            result.update(explanation=EXPLORER_NOTE, patterns=[])
            for key in (*OTHER_PEOPLE_KEYS, 'similar_users_count', 'summary', 'insight'):
                result.pop(key, None)
    return clean


def other_people(payload: Any) -> Any:
    """The two lists a plan holds about other people, for plan_matches:
    {"similar_users": [...], "retrieved_user_ids": [...]}, or None."""
    if not isinstance(payload, dict):
        return None
    for response in payload.get("agentResponses") or []:
        if _holds_other_people(response):
            result = response["result"]
            matches = result.get("similar_users")
            ids = result.get("retrieved_user_ids")
            return {
                "similar_users": matches if isinstance(matches, list) else [],
                "retrieved_user_ids": [str(i) for i in ids] if isinstance(ids, list) else [],
            }
    return None


def _holds_other_people(response: Any) -> bool:
    return (isinstance(response, dict)
            and response.get("agentId") == "pattern_recognition"
            and isinstance(response.get("result"), dict)
            and any(key in response["result"] for key in OTHER_PEOPLE_KEYS))
