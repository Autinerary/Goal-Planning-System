"""The onboarding funnel report's counting rules.

Run from backend/:  python -m unittest tests.test_onboarding_funnel -v
"""

import sys
import re
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.onboarding_funnel import (  # noqa: E402
    INSIDE_SCREENS,
    summarize_look_inside,
    render_look_inside,
    EARLY_PREFIX,
    EARLY_REASONS,
    AUDIENCE_LABELS,
    CURRENT_VERSION,
    START_EVENTS,
    START_NEEDS,
    START_ROLES,
    compute_start_here,
    render_start_here,
    AREAS,
    compare_versions,
    render_versions,
    render_feature_use,
    summarize_feature_use,
    render_last_seen,
    summarize_last_seen,
    render_ask_later,
    summarize_ask_later,
    render_heard_from,
    summarize_heard_from,
    RH_PROMPTS,
    RH_SETUP_STEPS,
    _ts,
    render_generation,
    summarize_generation,
    render_skips,
    summarize_skips,
    is_resourcehub,
    render_resourcehub,
    summarize_resourcehub,
    STOP_REASONS,
    USEFULNESS,
    compute_funnel,
    render,
    render_checkins,
    summarize_checkins,
    summarize_feedback,
    render_goal_helper,
    render_return_loop,
    summarize_goal_helper,
    summarize_return_loop,
    render_newsletter_and_stories,
    summarize_newsletter_and_stories,
    PROFILE_ITEMS,
    TOUR_TASKS,
    render_profile_card,
    summarize_profile_card,
    render_tour,
    summarize_tour,
    NO_ENERGY,
    SETUP_ENERGY,
    START_REFINE,
    render_ages,
    summarize_ages,
    render_energy,
    summarize_energy,
    render_feature_weeks,
    summarize_feature_weeks,
    render_first_resource,
    summarize_first_resource,
    render_journal,
    summarize_journal,
    render_setup_reminders,
    summarize_setup_reminders,
    render_setup_time,
    summarize_setup_time,
    render_start_refine,
    summarize_start_refine,
    render_still_using,
    summarize_still_using,
    DISPLAY_CHOICES,
    norm_group,
    render_by_norms,
    render_display_choices,
    render_first_page_leavers,
    render_first_weeks,
    render_not_found,
    render_success_markers,
    summarize_by_norms,
    summarize_display_choices,
    summarize_first_page_leavers,
    summarize_first_weeks,
    summarize_not_found,
    summarize_success_markers,
)

REPO = Path(__file__).resolve().parents[2]

V = CURRENT_VERSION


def ev(visitor, event, at, step=None, channel=None, version=V):
    return {"visitor_id": visitor, "event": event, "step": step, "channel": channel,
            "onboarding_version": version, "created_at": at}


class FunnelTests(unittest.TestCase):
    def test_stages_count_distinct_browsers(self):
        events = [
            ev("a", "landing_view", "2026-10-01T10:00:00+00:00", channel="tiktok"),
            ev("a", "landing_view", "2026-10-01T10:05:00+00:00", channel="tiktok"),
            ev("a", "signup_view", "2026-10-01T10:06:00+00:00"),
            ev("a", "signup_complete", "2026-10-01T10:08:00+00:00"),
            ev("a", "onboarding_step_view", "2026-10-01T10:09:00+00:00", step="character"),
            ev("a", "onboarding_step_view", "2026-10-01T10:09:30+00:00", step="character"),
            ev("b", "landing_view", "2026-10-01T11:00:00+00:00", channel="facebook"),
        ]
        o = compute_funnel(events)["overall"]
        self.assertEqual((o["visitors"], o["signup_view"], o["accounts"]), (2, 1, 1))
        self.assertEqual(o["steps"]["character"], 1)
        self.assertEqual(o["accounts_from_landing"], 1)

    def test_return_must_be_a_later_day_within_seven_days(self):
        signup = "2026-10-01T09:00:00+00:00"
        cases = {
            "same_day": ("2026-10-01T22:00:00+00:00", False),
            "day_3": ("2026-10-04T08:00:00+00:00", True),
            "day_7_edge": ("2026-10-08T09:00:00+00:00", True),
            "day_9": ("2026-10-10T08:00:00+00:00", False),
        }
        for name, (open_at, expected) in cases.items():
            events = [ev(name, "signup_complete", signup), ev(name, "app_open", open_at)]
            self.assertEqual(compute_funnel(events)["overall"]["returned"], int(expected), name)

    def test_app_open_without_an_account_is_not_a_return(self):
        events = [ev("x", "app_open", "2026-10-03T08:00:00+00:00")]
        self.assertEqual(compute_funnel(events)["overall"]["returned"], 0)

    def test_channel_comes_from_the_first_visit(self):
        events = [
            ev("a", "landing_view", "2026-10-01T10:00:00+00:00", channel="tiktok"),
            ev("a", "signup_complete", "2026-10-01T10:08:00+00:00"),
            ev("b", "landing_view", "2026-10-01T10:00:00+00:00"),
        ]
        by = compute_funnel(events)["by_channel"]
        self.assertEqual(by["tiktok"]["accounts"], 1)
        self.assertEqual(by["(none)"]["visitors"], 1)

    def test_test_traffic_and_other_versions_are_excluded(self):
        events = [
            ev("a", "landing_view", "2026-10-01T10:00:00+00:00", version="qa-local"),
            ev("b", "landing_view", "2026-10-01T10:00:00+00:00", version="old-flow"),
            ev("c", "landing_view", "2026-10-01T10:00:00+00:00"),
        ]
        self.assertEqual(compute_funnel(events)["overall"]["visitors"], 1)
        self.assertEqual(compute_funnel(events, "all")["overall"]["visitors"], 2)

    def test_compares_by_who_they_are_here_for(self):
        events = [
            ev("a", "signup_complete", "2026-10-01T10:00:00+00:00"),
            ev("a", "onboarding_complete", "2026-10-01T10:05:00+00:00"),
            ev("b", "signup_complete", "2026-10-01T11:00:00+00:00"),
        ]
        events[0]["user_id"] = events[1]["user_id"] = "u-a"
        events[2]["user_id"] = "u-b"
        f = compute_funnel(events, audience_by_user={"u-a": "child"})
        self.assertEqual(f["by_audience"]["my child"]["finished"], 1)
        self.assertEqual(f["by_audience"]["(not answered)"]["accounts"], 1)

    def test_survey_split_by_user_type(self):
        events = [ev("a", "signup_complete", "2026-10-01T10:00:00+00:00", channel="tiktok")]
        events[0]["user_id"] = "u-a"
        f = compute_funnel(events, audience_by_user={"u-a": "self"})
        rows = [{"user_id": "u-a", "info_before_signup": "about_right", "setup_ease": 5, "comment": None, "onboarding_version": V}]
        s = summarize_feedback(rows, people=f["people"])
        self.assertEqual(s["by_audience"]["myself"]["about_right_share"], 1.0)
        self.assertEqual(s["by_channel"]["tiktok"]["ease_median"], 5)
        self.assertIn("By who they are here for", render(f, s, show_comments=False))

    def test_empty_input_renders(self):
        text = render(compute_funnel([]), summarize_feedback([]), show_comments=False)
        self.assertIn("visited the landing page", text)
        self.assertIn("0 responses", text)


class StartHerePathTests(unittest.TestCase):
    def test_by_path_marks_the_three_beta_paths(self):
        events = []
        for i in range(5):   # five browsers on "myself + services", three of them act
            v = f"s{i}"
            events.append(ev(v, "start_pathway", "2026-10-12T10:00:00+00:00", step="self.services"))
            if i < 2:
                events.append(ev(v, "start_open", "2026-10-12T10:01:00+00:00", step="self.services.therapists"))
            if i == 2:
                events.append(ev(v, "start_save", "2026-10-12T10:01:00+00:00", step="self.services"))
        events.append(ev("w", "start_pathway", "2026-10-12T10:00:00+00:00", step="work.school_work"))
        s = compute_start_here(events)
        g = s["by_path"]["self.services"]
        self.assertEqual((g["people"], g["opened"], g["saved"], g["acted"]), (5, 2, 1, 3))
        text = render_start_here(s)
        self.assertRegex(text, r"\* myself \+ services +5 +40% +20% +60%")
        self.assertRegex(text, r"\* myself \+ similar experiences +0 ")
        self.assertRegex(text, r"\* my child \+ starter information +0 ")
        self.assertRegex(text, r"\n {4}teach / work with \+ school or work +<5 ")


class FeedbackTests(unittest.TestCase):
    def test_counts_and_median(self):
        rows = [
            {"info_before_signup": "too_little", "setup_ease": 2, "comment": "What is a norm?", "onboarding_version": V},
            {"info_before_signup": "about_right", "setup_ease": 4, "comment": None, "onboarding_version": V},
            {"info_before_signup": "about_right", "setup_ease": None, "comment": None, "onboarding_version": V},
            {"info_before_signup": "too_much", "setup_ease": 5, "comment": None, "onboarding_version": "qa-x"},
        ]
        s = summarize_feedback(rows)
        self.assertEqual(s["responses"], 3)
        self.assertEqual(s["info_before_signup"]["about_right"], 2)
        self.assertEqual(s["ease_median"], 3)
        self.assertEqual(len(s["comments"]), 1)
        self.assertIsNone(s["knows_next_share"])   # rows from before STEP 62

    def test_knows_what_to_do_next(self):
        rows = [{"next_step": "yes", "onboarding_version": V}, {"next_step": "yes", "onboarding_version": V},
                {"next_step": "not_sure", "onboarding_version": V}, {"next_step": "no", "onboarding_version": V},
                {"setup_ease": 4, "onboarding_version": V}]
        s = summarize_feedback(rows)
        self.assertEqual(dict(s["next_step"]), {"yes": 2, "not_sure": 1, "no": 1})
        self.assertEqual(s["knows_next_share"], 0.5)
        text = render(compute_funnel([]), s, show_comments=False)
        self.assertIn("knows what to do next: yes 2 (50%)   not sure 1 (25%)   no 1 (25%)", text)
        self.assertIn("knows next", text)

    def test_comments_hidden_unless_asked(self):
        rows = [{"info_before_signup": None, "setup_ease": None, "comment": "my name is X", "onboarding_version": V}]
        hidden = render(compute_funnel([]), summarize_feedback(rows), show_comments=False)
        shown = render(compute_funnel([]), summarize_feedback(rows), show_comments=True)
        self.assertNotIn("my name is X", hidden)
        self.assertIn("my name is X", shown)




class CheckinTests(unittest.TestCase):
    ROWS = [
        {"user_id": "u1", "kind": "inactive_email", "reason": "too_much", "usefulness": None, "comment": None},
        {"user_id": "u2", "kind": "welcome_back", "reason": "too_much", "usefulness": None, "comment": "hard to start"},
        {"user_id": "u3", "kind": "welcome_back", "reason": "no_time", "usefulness": None, "comment": None},
        {"user_id": "u1", "kind": "usefulness", "reason": None, "usefulness": "somewhat", "comment": None},
        {"user_id": "u4", "kind": "usefulness", "reason": None, "usefulness": "very", "comment": None},
    ]

    def test_counts_reasons_and_usefulness_separately(self):
        c = summarize_checkins(self.ROWS, {"u1": "child", "u2": "child", "u3": "self"})
        self.assertEqual(c["stopped"], 3)
        self.assertEqual((c["from_email"], c["on_return"]), (1, 2))
        self.assertEqual(c["reasons"]["too_much"], 2)
        self.assertEqual(c["useful"], 2)
        self.assertEqual(c["usefulness"]["very"], 1)
        self.assertEqual(c["by_audience"]["my child"]["reasons"]["too_much"], 2)
        self.assertEqual(c["by_audience"]["my child"]["usefulness"]["somewhat"], 1)
        # u4 never said who they are here for.
        self.assertEqual(c["by_audience"]["(not answered)"]["usefulness"]["very"], 1)

    def test_comments_only_with_flag(self):
        c = summarize_checkins(self.ROWS)
        self.assertNotIn("hard to start", render_checkins(c, show_comments=False))
        self.assertIn("hard to start", render_checkins(c, show_comments=True))

    def test_report_prints_no_ids(self):
        text = render_checkins(summarize_checkins(self.ROWS, {"u1": "child"}), show_comments=True)
        for uid in ("u1", "u2", "u3", "u4"):
            self.assertNotIn(uid, text)

    def test_answer_lists_match_the_app_and_the_database(self):
        ts = (REPO / "frontend/lib/checkin.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_checkins.sql").read_text()
        for key, _ in STOP_REASONS + USEFULNESS:
            self.assertIn(f"id: '{key}'", ts)
            self.assertIn(f"'{key}'", sql)


class SmallGroupTests(unittest.TestCase):
    def test_groups_under_five_are_not_shown_as_counts(self):
        # One person from tiktok, six from reddit.
        events = [ev("t1", "signup_complete", "2026-10-01T10:00:00+00:00", channel="tiktok")]
        events += [ev(f"r{i}", "signup_complete", "2026-10-01T10:00:00+00:00", channel="reddit") for i in range(6)]
        text = render(compute_funnel(events), summarize_feedback([]), show_comments=False)
        tiktok = next(line for line in text.splitlines() if line.strip().startswith("tiktok"))
        reddit = next(line for line in text.splitlines() if line.strip().startswith("reddit"))
        self.assertIn("<5", tiktok)
        self.assertNotIn("%", tiktok)
        self.assertIn(" 6 ", reddit)

    def test_checkin_groups_under_five_are_not_shown(self):
        rows = [{"user_id": "u1", "kind": "welcome_back", "reason": "no_time", "usefulness": None, "comment": None}]
        text = render_checkins(summarize_checkins(rows, {"u1": "child"}), show_comments=False)
        child = next(line for line in text.splitlines() if line.strip().startswith("my child"))
        self.assertIn("<5", child)
        self.assertNotIn("didn't have time", child)

    def test_qa_checkins_are_left_out(self):
        rows = [
            {"user_id": "u1", "kind": "welcome_back", "reason": "no_time", "usefulness": None, "comment": None,
             "onboarding_version": "qa-e2e"},
            {"user_id": "u2", "kind": "welcome_back", "reason": "too_much", "usefulness": None, "comment": None,
             "onboarding_version": "goalfirst-2026-10"},
        ]
        c = summarize_checkins(rows)
        self.assertEqual(c["stopped"], 1)
        self.assertEqual(dict(c["reasons"]), {"too_much": 1})


class GroupThreeMeasureTests(unittest.TestCase):
    """Riipen Labs, Group 3: return within 7 to 14 days, time to first
    meaningful action, and the self-reported channel."""

    def _ev(self, visitor, event, at, user=None):
        e = ev(visitor, event, at)
        e["user_id"] = user
        return e

    def test_returns_within_7_and_14_days(self):
        events = [
            self._ev("a", "signup_complete", "2026-10-01T10:00:00+00:00", "ua"),
            self._ev("a", "app_open", "2026-10-05T10:00:00+00:00", "ua"),   # day 4: counts for both
            self._ev("b", "signup_complete", "2026-10-01T10:00:00+00:00", "ub"),
            self._ev("b", "app_open", "2026-10-12T10:00:00+00:00", "ub"),   # day 11: 14-day only
            self._ev("c", "signup_complete", "2026-10-01T10:00:00+00:00", "uc"),
            self._ev("c", "app_open", "2026-10-20T10:00:00+00:00", "uc"),   # day 19: neither
        ]
        o = compute_funnel(events)["overall"]
        self.assertEqual((o["returned"], o["returned_14"]), (1, 2))

    def test_time_to_first_step(self):
        events = [
            self._ev("a", "signup_complete", "2026-10-01T10:00:00+00:00", "ua"),
            self._ev("b", "signup_complete", "2026-10-01T10:00:00+00:00", "ub"),
            self._ev("c", "signup_complete", "2026-10-01T10:00:00+00:00", "uc"),
        ]
        first_done = {
            "ua": "2026-10-01T12:00:00+00:00",   # 2 h
            "ub": "2026-10-02T14:00:00+00:00",   # 28 h
            "uc": "2026-09-30T10:00:00+00:00",   # before sign-up (an older path): ignored
        }
        o = compute_funnel(events, first_done_by_user=first_done)["overall"]
        self.assertEqual(o["first_step"], 2)
        self.assertAlmostEqual(o["first_step_median_hours"], 15.0)
        self.assertIn("marked a first step done        2", render(compute_funnel(events, first_done_by_user=first_done), summarize_feedback([]), False))

    def test_heard_from_counts_accounts_and_hides_small_groups(self):
        people = [{"user_id": f"u{i}", "account": True} for i in range(7)] + [{"user_id": "x", "account": False}]
        heard = {f"u{i}": "reddit" for i in range(5)}
        heard.update({"u5": "friend", "u6": "friend", "x": "tiktok"})
        counts = summarize_heard_from(people, heard)
        self.assertEqual(dict(counts), {"reddit": 5, "friend": 2})   # x never made an account
        text = render_heard_from(counts)
        self.assertIn("reddit                   5", text)
        self.assertIn("friend                  <5", text)
        self.assertNotIn("tiktok", text)



class StartHereTests(unittest.TestCase):
    """Riipen Labs, Group 4's measures for the guided "Start here"."""

    def journey(self, v, role="child", need="services", opened=("therapists",), useful=None, saved=False,
                signup=False, version=V):
        t = "2026-10-05T10:00:{:02d}+00:00"
        rows = [ev(v, "landing_view", t.format(0), version=version),
                ev(v, "start_role", t.format(1), step=role, version=version),
                ev(v, "start_pathway", t.format(2), step=f"{role}.{need}", version=version)]
        rows += [ev(v, "start_open", t.format(3), step=f"{role}.{need}.{item}", version=version) for item in opened]
        if useful:
            rows.append(ev(v, "start_useful", t.format(4), step=f"{role}.{need}.{useful}", version=version))
        if saved:
            rows.append(ev(v, "start_save", t.format(5), step=f"{role}.{need}", version=version))
        if signup:
            rows.append(ev(v, "signup_complete", t.format(6), version=version))
        return rows

    def test_completion_relevance_and_next_action(self):
        events = (self.journey("a", useful="yes", saved=True, signup=True)
                  + self.journey("b", opened=(), useful="no")
                  + [ev("c", "start_role", "2026-10-05T11:00:00+00:00", step="self")]
                  + [ev("d", "landing_view", "2026-10-05T11:00:00+00:00")])
        o = compute_start_here(events)["overall"]
        self.assertEqual(o["started"], 3)          # d never used it
        self.assertEqual(o["chose_role"], 3)
        self.assertEqual(o["pathway"], 2)          # c stopped after the first question
        self.assertEqual(o["opened"], 1)
        self.assertEqual(o["saved"], 1)
        self.assertEqual(o["next_action"], 1)      # b neither opened nor saved
        self.assertEqual((o["yes"], o["no"]), (1, 1))
        self.assertEqual(o["account_after"], 1)

    def test_a_sign_up_before_the_pathway_does_not_count(self):
        events = [ev("a", "signup_complete", "2026-10-05T09:00:00+00:00")] + self.journey("a")
        self.assertEqual(compute_start_here(events)["overall"]["account_after"], 0)

    def test_groups_count_each_browser_once(self):
        events = self.journey("a", need="services") + self.journey("a", need="learn", opened=("book",))
        s = compute_start_here(events)
        self.assertEqual(s["by_role"]["child"]["people"], 1)
        self.assertEqual(s["by_need"]["services"]["people"], 1)
        self.assertEqual(s["by_need"]["learn"]["opened"], 1)
        self.assertEqual(s["opened"][("services", "therapists")], 1)

    def test_test_traffic_is_left_out(self):
        events = self.journey("q", version="qa-start") + self.journey("a")
        self.assertEqual(compute_start_here(events)["overall"]["started"], 1)

    def test_small_groups_hidden(self):
        events = [row for i in range(6) for row in self.journey(f"p{i}", need="services")]
        events += self.journey("x", role="ally", need="sensory", opened=("sensory",))
        text = render_start_here(compute_start_here(events))
        services = next(line for line in text.splitlines() if line.strip().startswith("services"))
        sensory = next(line for line in text.splitlines() if line.strip().startswith("sensory tools"))
        self.assertIn(" 6 ", services)
        self.assertIn("<5", sensory)
        self.assertNotIn("%", sensory)
        self.assertIn("therapists", text)        # opened by 6
        self.assertNotIn("sensory  ", text.split("resources opened most")[1])

    def test_report_prints_no_ids(self):
        text = render_start_here(compute_start_here(self.journey("visitor-123")))
        self.assertNotIn("visitor-123", text)

    def test_answers_match_the_app_and_the_database(self):
        ts = (REPO / "frontend/lib/startHere.ts").read_text()
        route = (REPO / "frontend/app/api/events/route.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_start_here_events.sql").read_text()
        for key, _ in START_ROLES + START_NEEDS:
            self.assertIn(f"id: '{key}'", ts)
        for event in START_EVENTS:
            self.assertIn(f"'{event}'", route)
            self.assertIn(f"'{event}'", sql)
        self.assertIn("unsure", AUDIENCE_LABELS)


class Group5Tests(unittest.TestCase):
    """Riipen Labs, Group 5's measures."""

    def accounts(self, version, n, finished):
        rows = []
        for i in range(n):
            v = f"{version}-{i}"
            rows.append(ev(v, "signup_complete", "2026-10-05T10:00:00+00:00", version=version))
            if i < finished:
                rows.append(ev(v, "onboarding_complete", "2026-10-05T10:05:00+00:00", version=version))
        return rows

    def test_drop_off_by_version_and_the_40_percent_target(self):
        old = self.accounts("goalfirst-2026-10", 10, 5)     # 50% dropped off
        new = self.accounts("twostep-2026-10", 10, 8)       # 20%: 60% less
        for row in old:
            row["created_at"] = row["created_at"].replace("10-05", "10-01")
        rows = compare_versions(new + old + self.accounts("qa-x", 6, 0))
        self.assertEqual([r["version"] for r in rows], ["goalfirst-2026-10", "twostep-2026-10"])
        text = render_versions(rows)
        self.assertIn("-60%", text)
        self.assertIn("target met", text)

    def test_small_versions_hide_their_numbers(self):
        text = render_versions(compare_versions(self.accounts("twostep-2026-10", 3, 1)))
        line = next(l for l in text.splitlines() if "twostep" in l)
        self.assertIn("<5", line)
        self.assertNotIn("%", line)
        self.assertNotIn("drop-off twostep", text)

    def test_feature_use_counts_accounts_by_group(self):
        rows = []
        for i in range(6):
            uid = f"u{i}"
            rows.append({**ev(f"v{i}", "feature_use", "2026-10-05T10:00:00+00:00", step="calendar"), "user_id": uid})
            if i < 3:
                rows.append({**ev(f"v{i}", "feature_use", "2026-10-06T10:00:00+00:00", step="tidbits"), "user_id": uid})
        rows.append({**ev("w", "feature_use", "2026-10-05T10:00:00+00:00", step="journal"), "user_id": "parent1"})
        audience = {f"u{i}": "self" for i in range(6)} | {"parent1": "child"}
        f = summarize_feature_use(rows, V, audience)
        self.assertEqual(f["all"]["accounts"], 7)
        self.assertEqual(f["myself"]["areas"]["calendar"], 6)
        self.assertEqual(f["myself"]["areas"]["tidbits"], 3)
        text = render_feature_use(f)
        self.assertIn("myself", text)
        self.assertNotIn("my child", text)          # one account: not shown separately
        self.assertIn("1 group(s)", text)
        calendar = next(l for l in text.splitlines() if l.strip().startswith("Calendar"))
        self.assertIn("86%", calendar)               # 6 of 7 accounts
        self.assertNotIn("u0", text)

    def test_areas_match_the_app(self):
        ts = (REPO / "frontend/lib/funnel.ts").read_text()
        for area, _ in AREAS:
            self.assertIn(f"'{area}'", ts)
        sql = (REPO / "backend/database/migrations/2026_feature_use_events.sql").read_text()
        self.assertIn("'feature_use'", sql)

    def test_usefulness_in_the_first_two_weeks(self):
        rows = [
            {"user_id": "a", "kind": "usefulness", "usefulness": "very", "reason": None, "comment": None,
             "created_at": "2026-10-10T10:00:00+00:00"},
            {"user_id": "b", "kind": "usefulness", "usefulness": "not_yet", "reason": None, "comment": None,
             "created_at": "2026-11-30T10:00:00+00:00"},
        ]
        joined = {"a": "2026-10-01T09:00:00+00:00", "b": "2026-10-01T09:00:00+00:00"}
        c = summarize_checkins(rows, {}, joined)
        self.assertEqual(c["usefulness_early"]["very"], 1)
        self.assertEqual(sum(c["usefulness_early"].values()), 1)
        self.assertIn("first two weeks after sign-up (1 answers)", render_checkins(c, show_comments=False))


class WhereTheyLeaveTests(unittest.TestCase):
    """Riipen Labs, Group 6: track "where they click, leave, and whether they return"."""

    def use(self, uid, day, area):
        return {**ev(uid, "feature_use", f"2026-10-{day:02d}T10:00:00+00:00", step=area), "user_id": uid}

    def test_last_day_areas_for_people_away_two_weeks(self):
        from datetime import datetime, timezone
        now = datetime(2026, 10, 30, tzinfo=timezone.utc)
        events = []
        for i in range(6):                        # six people last seen on 10 Oct, on the calendar
            events += [self.use(f"a{i}", 5, "path"), self.use(f"a{i}", 10, "calendar")]
        events += [self.use("b", 10, "journal"), self.use("b", 25, "path")]   # back recently: not away
        s = summarize_last_seen(events, V, now)
        self.assertEqual((s["accounts"], s["away"]), (7, 6))
        self.assertEqual(s["areas"]["calendar"], 6)
        self.assertNotIn("path", s["areas"])      # only their last day counts
        text = render_last_seen(s)
        self.assertIn("Calendar", text)
        self.assertNotIn("a0", text)

    def test_few_people_away_shows_no_breakdown(self):
        from datetime import datetime, timezone
        s = summarize_last_seen([self.use("a", 1, "path")], V, datetime(2026, 10, 30, tzinfo=timezone.utc))
        self.assertIn("fewer than 5 so far", render_last_seen(s))


class Group7Tests(unittest.TestCase):
    """Riipen Labs, Group 7: time to first action, and questions asked later."""

    def test_time_to_first_opened_step(self):
        events = [ev("a", "signup_complete", "2026-10-05T10:00:00+00:00"),
                  ev("a", "feature_use", "2026-10-05T09:00:00+00:00", step="milestones"),   # before sign-up: ignored
                  ev("a", "feature_use", "2026-10-05T10:30:00+00:00", step="path"),
                  ev("a", "feature_use", "2026-10-05T12:00:00+00:00", step="milestones")]
        o = compute_funnel(events)["overall"]
        self.assertEqual(o["first_open"], 1)
        self.assertAlmostEqual(o["first_open_median_hours"], 2.0)
        self.assertIn("opened their first step", render(compute_funnel(events), summarize_feedback([]), False))

    def test_questions_asked_later(self):
        events = []
        for i in range(6):
            v = f"v{i}"
            events.append(ev(v, "ask_later", "2026-10-05T10:00:00+00:00", step="shown.location"))
            if i < 3:
                events.append(ev(v, "ask_later", "2026-10-05T10:01:00+00:00", step="done.location"))
            elif i < 5:
                events.append(ev(v, "ask_later", "2026-10-05T10:01:00+00:00", step="closed.location"))
        events += [ev("w", "ask_later", "2026-10-15T10:00:00+00:00", step="shown.makeItYours"),
                   ev("w", "ask_later", "2026-10-15T10:01:00+00:00", step="done.character")]
        s = summarize_ask_later(events)
        self.assertEqual(s["location"], {"shown": 6, "done": 3, "closed": 2})
        self.assertEqual(s["makeItYours"], {"shown": 1, "done": 1, "closed": 0})
        text = render_ask_later(s)
        location = next(l for l in text.splitlines() if l.strip().startswith("Location"))
        self.assertIn("50%", location)
        make = next(l for l in text.splitlines() if l.strip().startswith("Character"))
        self.assertIn("<5", make)

    def test_ask_later_matches_the_app_and_the_database(self):
        ts = (REPO / "frontend/lib/askLater.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_ask_later_events.sql").read_text()
        for group in ("location", "aboutYou", "makeItYours"):
            self.assertIn(f"id: '{group}'", ts)
        self.assertIn("'ask_later'", sql)


class Group8Tests(unittest.TestCase):
    """Riipen Labs, Group 8: ResourceHub's three-step setup, the first place
    opened, results within the radius, and prompts that ask for more later."""

    RH = "rh-3step-2026-10"

    def rh(self, visitor, event, at, step=None, version=None):
        return ev(visitor, event, at, step=step, version=version or self.RH)

    def test_setup_completion_and_first_place(self):
        events = []
        for i in range(6):
            v = f"p{i}"
            events.append(self.rh(v, "rh_visit", "2026-10-06T10:00:00+00:00"))
            events.append(self.rh(v, "rh_setup_step", "2026-10-06T10:01:00+00:00", "role"))
            if i < 5:
                events.append(self.rh(v, "rh_setup_step", "2026-10-06T10:02:00+00:00", "topic"))
            if i < 4:
                events.append(self.rh(v, "rh_setup_complete", "2026-10-06T10:03:00+00:00", "topic" if i < 3 else "no_topic"))
                events.append(self.rh(v, "rh_setup_step", "2026-10-06T10:03:00+00:00", "first"))
                events.append(self.rh(v, "rh_first_resource", "2026-10-06T12:00:00+00:00", "setup"))
                # A later "first" from the same browser does not count twice.
                events.append(self.rh(v, "rh_first_resource", "2026-10-07T12:00:00+00:00", "browse"))
        events.append(self.rh("x", "rh_first_resource", "2026-10-06T12:00:00+00:00", "browse"))
        s = summarize_resourcehub(events)
        self.assertEqual(s["visits"], 6)
        self.assertEqual(s["steps"], {"role": 6, "topic": 5, "first": 4})
        self.assertEqual(s["finished"], 4)
        self.assertEqual(s["finished_with_topic"], 3)
        self.assertEqual(s["opened"], 5)
        self.assertEqual(s["opened_from_setup"], 4)
        self.assertAlmostEqual(s["first_open_median_hours"], 2.0)
        self.assertAlmostEqual(s["setup_to_open_median_hours"], 119 / 60)
        text = render_resourcehub(s)
        self.assertIn("finished setup                     4 (67% of those who started)", text)
        self.assertIn("median 2.0 h after their first visit", text)

    def test_coming_back_within_7_and_14_days(self):
        events = []
        # Five first visits on 6 October. a: back on the 9th; b: back on the
        # 18th (within 14 days, not 7); c: back the same day only; d: never;
        # e: the first release, a visit with no step, back on the 7th.
        for v in "abcde":
            events.append(self.rh(v, "rh_visit", "2026-10-06T10:00:00+00:00", None if v == "e" else "first"))
        events += [self.rh("a", "rh_visit", "2026-10-09T10:00:00+00:00", "return"),
                   self.rh("b", "rh_visit", "2026-10-18T09:00:00+00:00", "return"),
                   self.rh("c", "rh_visit", "2026-10-06T20:00:00+00:00", "return"),
                   self.rh("e", "rh_visit", "2026-10-07T08:00:00+00:00", "return")]
        s = summarize_resourcehub(events)
        self.assertEqual(s["visits"], 5)
        self.assertEqual(s["back"]["visit_7"], 2)
        self.assertEqual(s["back"]["visit_14"], 3)
        self.assertIn("within 7 days 40%, within 14 days 60% of first visits", render_resourcehub(s))

    def test_results_within_the_radius_and_prompts(self):
        events = [self.rh("a", "rh_search", "2026-10-06T10:00:00+00:00", "12/20"),
                  self.rh("a", "rh_search", "2026-10-06T10:01:00+00:00", "0/20"),
                  self.rh("b", "rh_search", "2026-10-06T10:02:00+00:00", "8/10"),
                  self.rh("b", "rh_search", "2026-10-06T10:03:00+00:00", "20/20"),
                  self.rh("c", "rh_search", "2026-10-06T10:04:00+00:00", "0/10"),
                  self.rh("c", "rh_search", "2026-10-06T10:05:00+00:00", "9/3")]  # impossible: dropped
        for i in range(5):
            v = f"q{i}"
            events.append(self.rh(v, "rh_prompt", "2026-10-06T10:00:00+00:00", "shown.add_topic"))
            events.append(self.rh(v, "rh_prompt", "2026-10-06T10:01:00+00:00", "yes.add_topic" if i < 2 else "no.add_topic"))
        events.append(self.rh("z", "rh_prompt", "2026-10-06T10:00:00+00:00", "shown.sharpen"))
        s = summarize_resourcehub(events)
        self.assertEqual((s["searches"], s["near"], s["shown"]), (5, 40, 80))
        self.assertEqual(s["prompts"]["add_topic"], {"shown": 5, "yes": 2, "no": 3, "later": 0})
        text = render_resourcehub(s)
        self.assertIn("50% of first-page places within the radius", text)
        add = next(l for l in text.splitlines() if l.strip().startswith("Add a searched topic"))
        self.assertIn("40%", add)
        sharpen = next(l for l in text.splitlines() if l.strip().startswith("Welcome back"))
        self.assertIn("<5", sharpen)

    def test_test_traffic_and_small_groups(self):
        events = [self.rh("t", "rh_visit", "2026-10-06T10:00:00+00:00", version="qa-rh"),
                  self.rh("u", "rh_setup_step", "2026-10-06T10:00:00+00:00", "role")]
        s = summarize_resourcehub(events)
        self.assertEqual(s["visits"], 0)
        self.assertIn("started setup                      <5", render_resourcehub(s))

    def test_kept_out_of_goal_plannings_funnel(self):
        rh = self.rh("a", "rh_visit", "2026-10-06T10:00:00+00:00", version=V)
        self.assertTrue(is_resourcehub(rh))
        self.assertFalse(is_resourcehub(ev("a", "landing_view", "2026-10-06T10:00:00+00:00")))

    def test_vocabulary_matches_resourcehub_and_the_database(self):
        setup = (REPO / "servicehub-mvp/lib/onboarding/setup.ts").read_text()
        track = (REPO / "servicehub-mvp/lib/track.ts").read_text()
        api = (REPO / "servicehub-mvp/app/api/events/route.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_resourcehub_events.sql").read_text()
        self.assertIn(f"SETUP_STEPS = [{', '.join(repr(x) for x in RH_SETUP_STEPS)}] as const", setup)
        self.assertIn(f"PROMPT_IDS = [{', '.join(repr(p) for p, _ in RH_PROMPTS)}] as const", track)
        self.assertIn(f"SETUP_VERSION = '{self.RH}'", setup)
        for event in ("rh_visit", "rh_setup_step", "rh_setup_complete", "rh_first_resource", "rh_search", "rh_prompt"):
            self.assertIn(f"'{event}'", sql)
            self.assertIn(f"{event}:", api)
        # STEP 51 keeps every earlier event, so it can replace STEP 50.
        for event in ("landing_view", "feature_use", "ask_later"):
            self.assertIn(f"'{event}'", sql)

    def test_needs_match_start_here(self):
        setup = (REPO / "servicehub-mvp/lib/onboarding/setup.ts").read_text()
        start = (REPO / "frontend/lib/startHere.ts").read_text()
        for need in ("services", "community", "school_work", "sensory"):
            self.assertIn(f"id: '{need}'", setup)
            self.assertIn(f"id: '{need}'", start)


class Group9Tests(unittest.TestCase):
    """Riipen Labs, Group 9: setup "freezing", which was path generation
    failing when a second one ran beside the first."""

    def job(self, user, status, start, seconds=None, error=None):
        row = {"user_id": user, "status": status, "created_at": start, "error": error}
        if seconds is not None:
            t = _ts(start)
            row["finished_at"] = (t + __import__("datetime").timedelta(seconds=seconds)).isoformat()
        return row

    def test_making_the_path(self):
        busy = "Too many requests in the last minute. Please wait a moment and try again."
        rows = [self.job(f"u{i}", "succeeded", "2026-10-12T10:00:00+00:00", 30 + i) for i in range(5)]
        rows += [self.job("u5", "failed", "2026-10-12T10:00:00+00:00", 20, busy),
                 self.job("u5", "failed", "2026-10-12T10:00:30+00:00", 2, busy),
                 self.job("u5", "succeeded", "2026-10-12T10:02:00+00:00", 40),
                 self.job("x", "failed", "2026-10-12T10:00:00+00:00", 1, busy)]   # not in this funnel
        g = summarize_generation(rows, {f"u{i}" for i in range(6)})
        self.assertEqual((g["people"], g["got_path"], g["more_than_one_try"]), (6, 6, 1))
        self.assertEqual((g["attempts"], g["failed"]), (8, 2))
        self.assertEqual(g["median_s"], 32.5)
        text = render_generation(g)
        self.assertIn("got a path                         6 (100%)", text)
        self.assertIn("attempts that failed               2 of 8", text)
        self.assertNotIn("Too many requests", text)   # fewer than 5 failures: no reasons shown

    def test_small_groups_hidden(self):
        g = summarize_generation([self.job("u0", "succeeded", "2026-10-12T10:00:00+00:00", 30)], {"u0"})
        self.assertIn("people who started one             <5", render_generation(g))

    def test_postgres_timestamps(self):
        self.assertEqual(_ts("2026-10-05T03:25:46.95505+00:00").microsecond, 955050)
        self.assertEqual(_ts("2026-10-05T03:25:46Z").second, 46)

    def test_the_app_wakes_the_backend_and_waits_for_it(self):
        wake = (REPO / "frontend/lib/wakeBackend.ts").read_text()
        self.assertIn("/health", wake)
        for page in ("signup", "login", "onboarding"):
            self.assertIn("wakeBackend()", (REPO / f"frontend/app/{page}/page.tsx").read_text(), page)
        setup = (REPO / "frontend/app/onboarding/page.tsx").read_text()
        enqueue = setup[setup.index("/api/onboarding/jobs`, onboardingBody"):]
        self.assertIn("timeout: 60000", enqueue[:300])


class Group10Tests(unittest.TestCase):
    """Riipen Labs, Group 10: time to first value, where people pause or
    repeat setup steps, and check-ins that adjust the path."""

    def test_time_to_first_value(self):
        events = []
        for i in range(5):
            v = f"v{i}"
            events.append(ev(v, "signup_complete", "2026-10-12T10:00:00+00:00"))
        events += [
            ev("v0", "start_open", "2026-10-12T09:00:00+00:00", step="self.services.therapists"),  # before sign-up
            ev("v0", "start_open", "2026-10-12T10:10:00+00:00", step="self.services.therapists"),
            ev("v1", "feature_use", "2026-10-12T10:30:00+00:00", step="milestones"),
            ev("v2", "feature_use", "2026-10-13T10:00:00+00:00", step="resourcehub"),
            ev("v3", "feature_use", "2026-10-12T10:05:00+00:00", step="settings"),                # not a value
        ]
        o = compute_funnel(events)["overall"]
        self.assertEqual(o["first_value"], 3)
        self.assertEqual(o["first_value_same_day"], 2)
        self.assertAlmostEqual(o["first_value_median_hours"], 0.5)
        text = render(compute_funnel(events), summarize_feedback([]), False)
        self.assertIn("reached something useful        3   (60% of accounts), median 30 min after sign-up; 2 on the day", text)

    def test_pauses_and_steps_people_come_back_to(self):
        events = []
        for i in range(5):
            v = f"v{i}"
            events += [ev(v, "onboarding_step_view", "2026-10-12T10:00:00+00:00", step="about"),
                       ev(v, "onboarding_step_view", f"2026-10-12T10:00:{40 + i:02d}+00:00", step="goalsAndDreams")]
            if i < 2:   # two went back to the first step, then on again
                events += [ev(v, "onboarding_step_view", "2026-10-12T10:01:30+00:00", step="about"),
                           ev(v, "onboarding_step_view", "2026-10-12T10:02:00+00:00", step="goalsAndDreams")]
        o = compute_funnel(events)["overall"]
        self.assertEqual(o["step_came_back"]["about"], 2)
        self.assertEqual(o["step_median_seconds"]["about"], 42)
        text = render(compute_funnel(events), summarize_feedback([]), False)
        about = next(l for l in text.splitlines() if l.strip().startswith("About you") and "came back" not in l and "%" in l)
        self.assertIn("42 s", about)
        self.assertIn("40%", about)

    def test_setup_sends_every_step_visit(self):
        setup = (REPO / "frontend/app/onboarding/page.tsx").read_text()
        self.assertIn("lastStepTracked.current === currentStep", setup)
        self.assertNotIn("stepsSeen.current.has(currentStep)) return", setup)

    def test_check_in_answers_offer_real_adjustments(self):
        import re
        checkin = (REPO / "frontend/lib/checkin.ts").read_text()
        answers = set(re.findall(r"\{ id: '([a-z_]+)', label:", checkin))
        block = checkin[checkin.index("export const ADJUSTMENTS"):]
        keys = set(re.findall(r"^  ([a-z_]+): \[", block, re.M))
        self.assertTrue(keys and keys <= answers, keys - answers)
        for href in set(re.findall(r"href: '(/[a-z/-]+)", checkin)) - {"/search"}:
            self.assertTrue((REPO / f"frontend/app{href}/page.tsx").exists(), href)
        self.assertIn("ADJUSTMENTS[choice]", (REPO / "frontend/app/components/CheckinQuestion.tsx").read_text())


class Group11Tests(unittest.TestCase):
    """Riipen Labs, Group 11: 1-, 7- and 14-day return by segment and
    channel, opt-in rates, three segments to bring back, first-week saves,
    and the AI goal helper against the standard goal step."""

    def _ev(self, visitor, event, at, step=None, user=None, channel=None):
        e = ev(visitor, event, at, step=step, channel=channel)
        e["user_id"] = user
        return e

    def test_next_day_return(self):
        events = [
            self._ev("a", "signup_complete", "2026-10-01T22:00:00+00:00", user="ua"),
            self._ev("a", "app_open", "2026-10-02T08:00:00+00:00", user="ua"),    # next day
            self._ev("b", "signup_complete", "2026-10-01T10:00:00+00:00", user="ub"),
            self._ev("b", "app_open", "2026-10-01T18:00:00+00:00", user="ub"),    # same day: no
            self._ev("b", "app_open", "2026-10-03T10:00:00+00:00", user="ub"),    # day 2: no
        ]
        o = compute_funnel(events)["overall"]
        self.assertEqual((o["returned_next_day"], o["returned"], o["returned_14"]), (1, 2, 2))
        text = render(compute_funnel(events), summarize_feedback([]), False)
        self.assertIn("returned the next day           1   (50% of accounts)", text)

    def test_return_columns_by_channel(self):
        events = []
        for i in range(5):
            v = f"t{i}"
            events.append(self._ev(v, "signup_complete", "2026-10-01T10:00:00+00:00", user=f"u{i}", channel="tiktok"))
            if i < 2:
                events.append(self._ev(v, "app_open", "2026-10-02T10:00:00+00:00", user=f"u{i}", channel="tiktok"))
            if i == 2:
                events.append(self._ev(v, "app_open", "2026-10-12T10:00:00+00:00", user=f"u{i}", channel="tiktok"))
        text = render(compute_funnel(events), summarize_feedback([]), False)
        header = next(l for l in text.splitlines() if "next day" in l and "in 14d" in l)
        row = next(l for l in text.splitlines() if l.strip().startswith("tiktok"))
        self.assertTrue(header)
        self.assertEqual(row.split()[1:6], ["5", "0%", "40%", "40%", "60%"])

    def test_three_segments_opt_ins_and_first_week_saves(self):
        events = [self._ev("visitor", "landing_view", "2026-10-01T09:00:00+00:00")]
        for i in range(6):
            v, u = f"v{i}", f"u{i}"
            events += [self._ev(v, "landing_view", "2026-10-01T09:00:00+00:00"),
                       self._ev(v, "signup_complete", "2026-10-01T10:00:00+00:00", user=u),
                       self._ev(v, "onboarding_step_view", "2026-10-01T10:01:00+00:00", step="about", user=u)]
            if i < 5:   # five reached the goal step
                events.append(self._ev(v, "onboarding_step_view", "2026-10-01T10:02:00+00:00", step="goalsAndDreams", user=u))
            if i < 3:
                events.append(self._ev(v, "onboarding_complete", "2026-10-01T10:05:00+00:00", user=u))
        # v4 left on the goal step and came back the next day, still unfinished.
        events.append(self._ev("v4", "onboarding_step_view", "2026-10-02T10:00:00+00:00", step="goalsAndDreams", user="u4"))
        funnel = compute_funnel(events)
        prefs = {
            "u0": {"reminders": {"enabled": True, "consent": True}, "checkin": {"optIn": True}},
            "u1": {"reminders": {"enabled": True, "consent": False}},   # not consented: not counted
            "u3": {"setupReminder": {"requestedAt": "2026-10-01T10:03:00+00:00"},
                   "weeklyPicks": {"enabled": True}},
            "u5": {"weeklyPicks": {"enabled": False}},                   # turned off: not counted
            "u4": {"setupReminder": None},                                # asked, then cancelled
        }
        saves = {"u0": "2026-10-03T10:00:00+00:00",      # day 2: counts
                 "u1": "2026-10-20T10:00:00+00:00",      # day 19: no
                 "u2": "2026-09-30T10:00:00+00:00",      # before sign-up: no
                 "u3": "2026-10-01T20:00:00+00:00"}      # the same evening: the first day and the first week
        r = summarize_return_loop(funnel["people"], prefs, {"u2"}, saves)
        self.assertEqual(r["visited_only"], 1)
        self.assertEqual((r["accounts"], r["stopped"], r["finished"]), (6, 3, 3))
        self.assertEqual(dict(r["stopped_at"]), {"goalsAndDreams": 2, "about": 1})
        self.assertEqual((r["resumed"], r["resumed_finished"]), (1, 0))
        self.assertEqual((r["reminders"], r["checkin"], r["push"], r["weekly"], r["any_opt_in"]), (1, 1, 1, 1, 3))
        self.assertEqual((r["saved_first_day"], r["saved_first_week"]), (1, 2))
        # Reminders to finish setup have their own section now (Groups 20 and 24).
        self.assertEqual(summarize_setup_reminders(funnel["people"], prefs)["asked"], 1)
        text = render_return_loop(r)
        self.assertIn("visited, no account yet          <5", text)
        self.assertIn("finished setup                   <5", text)
        self.assertIn("opted in, of 6 accounts: daily reminder emails <5", text)
        self.assertIn("weekly email <5; any of them <5", text)
        self.assertNotIn("%", text)   # every group is under five

    def test_goal_helper_compared_with_the_standard_step(self):
        events = []
        for i in range(12):
            v, u = f"g{i}", f"u{i}"
            events += [self._ev(v, "signup_complete", "2026-10-01T10:00:00+00:00", user=u),
                       self._ev(v, "onboarding_step_view", "2026-10-01T10:02:00+00:00", step="goalsAndDreams", user=u)]
            if i < 6:
                events.append(self._ev(v, "feature_use", "2026-10-01T10:03:00+00:00", step="goal_helper", user=u))
            if i < 4:
                events.append(self._ev(v, "feature_use", "2026-10-01T10:04:00+00:00", step="goal_helper_pick", user=u))
            if i in (0, 1, 2, 3, 4, 6, 7, 8):
                events.append(self._ev(v, "onboarding_complete", "2026-10-01T10:05:00+00:00", user=u))
        g = summarize_goal_helper(compute_funnel(events)["people"])
        self.assertEqual(g, {"reached": 12, "used": 6, "picked": 4, "used_finished": 5, "others": 6, "others_finished": 3, "chat": 0, "chat_finished": 0})
        text = render_goal_helper(g)
        self.assertIn("got suggestions                  6   (50%); added one: 67%", text)
        self.assertIn("with the helper 83%, without it 50%", text)
        # Helper events are not parts of the app.
        self.assertNotIn("goal_helper", render_feature_use(summarize_feature_use(events)))

    def test_goal_helper_hides_small_numbers(self):
        self.assertIn("<5", render_goal_helper({"reached": 9, "used": 2, "picked": 1, "used_finished": 1, "others": 7, "others_finished": 3}))

    def test_helper_events_are_accepted_and_sent(self):
        funnel_ts = (REPO / "frontend/lib/funnel.ts").read_text()
        # Later actions are added after these (Groups 20 to 24: life_areas, page_guide).
        self.assertIn("export const ACTION_IDS = ['goal_helper', 'goal_helper_pick', 'setup_chat'", funnel_ts)
        helper = (REPO / "frontend/app/components/GoalHelper.tsx").read_text()
        self.assertIn("track('feature_use', 'goal_helper')", helper)
        self.assertIn("track('feature_use', 'goal_helper_pick')", helper)
        self.assertIn("AI helper", helper)

class Group11FinishTests(unittest.TestCase):
    def test_chat_setup_is_counted(self):
        events = []
        for i in range(6):
            v, u = f"c{i}", f"u{i}"
            events.append({**ev(v, "signup_complete", "2026-10-01T10:00:00+00:00"), "user_id": u})
            events.append({**ev(v, "feature_use", "2026-10-01T10:01:00+00:00", step="setup_chat"), "user_id": u})
            if i < 3:
                events.append({**ev(v, "onboarding_complete", "2026-10-01T10:05:00+00:00"), "user_id": u})
        g = summarize_goal_helper(compute_funnel(events)["people"])
        self.assertEqual((g["chat"], g["chat_finished"]), (6, 3))
        self.assertIn("answered setup as a chat         6, finished setup 50%", render_goal_helper(g))

    def test_email_and_stories_counts_hide_small_groups(self):
        subs = [{"status": "confirmed", "weekly": True, "list_sent_at": "x"}] * 6 + [{"status": "pending"}] * 2
        n = summarize_newsletter_and_stories(subs, [{"status": "submitted"}])
        text = render_newsletter_and_stories(n)
        self.assertIn("confirmed 6, not yet confirmed <5", text)
        self.assertIn("weekly email 6; lists sent 6", text)
        self.assertIn("submitted <5", text)



class SkipSetupTests(unittest.TestCase):
    """Group 33's "Skip Onboarding": who skipped, and who made a plan later."""

    def test_counts_skips_and_plans_made_later(self):
        users = ([{"user_metadata": {"setup_skipped": True}}] * 4
                 + [{"user_metadata": {"setup_skipped": True, "has_completed_onboarding": True}}] * 2
                 + [{"user_metadata": {"has_completed_onboarding": True}}, {"user_metadata": {}}, {}])
        s = summarize_skips(users)
        # None of them recorded where they went (from before paced-2026-10): their path.
        self.assertEqual(s, {"skipped": 6, "made_a_plan": 2, "to_resources": 0, "to_path": 6})
        text = render_skips(s)
        self.assertIn("skipped setup                      6", text)
        self.assertIn("made a plan later                  2 (33%)", text)

    def test_small_numbers_are_hidden(self):
        self.assertIn("skipped setup                      <5", render_skips(summarize_skips([{"user_metadata": {"setup_skipped": True}}] * 3)))
        self.assertIn("skipped setup                      0", render_skips(summarize_skips([])))


class DeviceAndFeedbackTests(unittest.TestCase):
    """Group 33's "mobile metrics" and Group 31's feedback at any time (STEP 69)."""

    def test_funnel_is_split_by_device(self):
        events = []
        for i in range(5):
            events.append(dict(ev(f"p{i}", "signup_complete", "2026-10-12T10:00:00+00:00"), device="phone"))
            events.append(dict(ev(f"p{i}", "onboarding_complete", "2026-10-12T10:05:00+00:00"), device="phone"))
        for i in range(6):
            events.append(dict(ev(f"c{i}", "signup_complete", "2026-10-12T10:00:00+00:00"), device="computer"))
        events.append(ev("old", "signup_complete", "2026-10-01T10:00:00+00:00"))  # before STEP 69
        f = compute_funnel(events)
        self.assertEqual(f["by_device"]["phone"]["accounts"], 5)
        self.assertEqual(f["by_device"]["phone"]["finished"], 5)
        self.assertEqual(f["by_device"]["computer"]["finished"], 0)
        self.assertEqual(f["by_device"]["(not recorded)"]["accounts"], 1)
        text = render(f, summarize_feedback([]), show_comments=False)
        self.assertIn("== By device (phone, tablet or computer)", text)
        phone = next(line for line in text.splitlines() if line.strip().startswith("phone"))
        self.assertIn("100%", phone)
        not_recorded = next(line for line in text.splitlines() if line.strip().startswith("(not recorded)"))
        self.assertIn("<5", not_recorded)

    def test_feedback_sent_any_time_is_counted_apart(self):
        rows = [
            {"user_id": "u1", "kind": "usefulness", "reason": None, "usefulness": "very", "comment": None},
            {"user_id": "u2", "kind": "feedback", "reason": None, "usefulness": "not_yet", "comment": "Races is a lot"},
            {"user_id": "u3", "kind": "feedback", "reason": None, "usefulness": None, "comment": "Missing a dentist"},
        ]
        c = summarize_checkins(rows)
        self.assertEqual(c["useful"], 1)
        self.assertEqual(c["usefulness"]["not_yet"], 0)
        self.assertEqual(c["sent"], 2)
        self.assertEqual(c["sent_usefulness"]["not_yet"], 1)
        text = render_checkins(c, show_comments=False)
        self.assertIn("Sent at any time", text)
        self.assertIn(": 2 answers", text)
        self.assertNotIn("Races is a lot", text)
        self.assertIn("[feedback] Races is a lot", render_checkins(c, show_comments=True))

    def test_the_kinds_match_the_app_and_the_database(self):
        ts = (REPO / "frontend/lib/checkin.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_feedback_and_device.sql").read_text()
        for kind in ("inactive_email", "welcome_back", "usefulness", "feedback"):
            self.assertIn(f"'{kind}'", ts)
            self.assertIn(f"'{kind}'", sql)
        for device in ("phone", "tablet", "computer"):
            self.assertIn(f"'{device}'", sql)
            self.assertIn(f"'{device}'", (REPO / "frontend/lib/funnel.ts").read_text())



class ExpressSetupTests(unittest.TestCase):
    """Riipen Labs, Groups 25 to 30: setup without the optional extras
    (express-2026-10), the "Complete your profile" card, the tour's tasks,
    day-30 returns, and "Was making your account clear and quick?"."""

    def test_the_version_matches_the_app(self):
        ts = (REPO / "frontend/lib/funnel.ts").read_text()
        self.assertIn(f"export const ONBOARDING_VERSION = '{CURRENT_VERSION}'", ts)
        self.assertEqual(CURRENT_VERSION, "hubfirst-2026-12")

    def test_return_within_thirty_days(self):
        signup = "2026-10-01T09:00:00+00:00"
        events = [ev("a", "signup_complete", signup), ev("a", "app_open", "2026-10-25T10:00:00+00:00"),   # day 24
                  ev("b", "signup_complete", signup), ev("b", "app_open", "2026-11-05T10:00:00+00:00")]   # day 35
        o = compute_funnel(events)["overall"]
        self.assertEqual((o["returned_14"], o["returned_30"]), (0, 1))
        text = render(compute_funnel(events), summarize_feedback([]), False)
        self.assertIn("returned within 30 days         1   (50% of accounts)", text)
        header = next(l for l in text.splitlines() if "in 14d" in l and "in 30d" in l)
        self.assertTrue(header)

    def test_extras_nobody_reached_are_left_out(self):
        events = [ev("a", "onboarding_step_view", "2026-10-12T10:00:00+00:00", step="about")]
        text = render(compute_funnel(events), summarize_feedback([]), False)
        self.assertNotIn("extra: Norms", text)
        old = [ev("a", "onboarding_step_view", "2026-10-02T10:00:00+00:00", step="barrierConnections", version="twostep-2026-10")]
        self.assertIn("extra: Norms", render(compute_funnel(old, "twostep-2026-10"), summarize_feedback([]), False))

    def test_signup_clear_is_counted(self):
        rows = [{"user_id": f"u{i}", "signup_clear": c, "onboarding_version": V} for i, c in enumerate(["yes", "yes", "mostly", "no"])]
        text = render(compute_funnel([]), summarize_feedback(rows), False)
        self.assertIn("making the account was clear and quick: yes 2 (50%)   mostly 1 (25%)   no 1 (25%)", text)

    def test_profile_card_answers_by_question(self):
        events = []
        for i in range(6):
            events.append(ev(f"v{i}", "ask_later", "2026-10-12T10:00:00+00:00", step="shown.profile"))
        for i in range(5):
            events.append(ev(f"v{i}", "ask_later", "2026-10-12T10:05:00+00:00", step="done.profile.location"))
        events.append(ev("v0", "ask_later", "2026-10-12T10:06:00+00:00", step="done.profile.motivation"))
        events.append(ev("v0", "ask_later", "2026-10-12T10:07:00+00:00", step="done.profile.nonsense"))
        s = summarize_profile_card(events)
        self.assertEqual((s["shown"], s["any_done"]), (6, 5))
        self.assertEqual(s["done"]["location"], 5)
        self.assertEqual(s["done"]["motivation"], 1)
        text = render_profile_card(s)
        self.assertIn("answered at least one          5   (83% of those shown)", text)
        city = next(l for l in text.splitlines() if l.strip().startswith("Your city"))
        self.assertIn("83%", city)
        motivation = next(l for l in text.splitlines() if l.strip().startswith("What motivates you"))
        self.assertIn("<5", motivation)
        # The old ask-later summary does not count the card's events.
        self.assertEqual(summarize_ask_later(events)["location"]["done"], 0)

    def test_tour_tasks(self):
        events = []
        for i in range(5):
            events.append(ev(f"t{i}", "tour", "2026-10-12T10:00:00+00:00", step="start"))
            events.append(ev(f"t{i}", "tour", "2026-10-12T10:01:00+00:00", step="task.next_step" if i < 4 else "skip.next_step"))
        events.append(ev("t0", "tour", "2026-10-12T10:05:00+00:00", step="finish"))
        events.append(ev("t1", "tour", "2026-10-12T10:05:00+00:00", step="close"))
        s = summarize_tour(events)
        self.assertEqual((s["started"], s["finished"], s["closed"]), (5, 1, 1))
        self.assertEqual(s["tasks"]["next_step"], {"done": 4, "skipped": 1})
        text = render_tour(s)
        row = next(l for l in text.splitlines() if l.strip().startswith("Open your next step"))
        self.assertEqual(row.split()[-2:], ["80%", "20%"])
        self.assertIn("fewer than 5", render_tour(summarize_tour(events[:2])))

    def test_items_and_tasks_match_the_app_and_the_database(self):
        items = (REPO / "frontend/lib/profileItems.ts").read_text()
        for item, _ in PROFILE_ITEMS:
            self.assertIn(f"id: '{item}'", items)
        funnel = (REPO / "frontend/lib/funnel.ts").read_text()
        for task, _ in TOUR_TASKS:
            self.assertIn(f"'{task}'", funnel)
            self.assertIn(f"id: '{task}'" if task != "resourcehub" else "task.resourcehub", (REPO / "frontend/app/components/InteractiveDemo.tsx").read_text())
        sql = (REPO / "backend/database/migrations/2026_express_setup.sql").read_text()
        self.assertIn("'tour'", sql)
        for answer in ("yes", "mostly", "no"):
            self.assertIn(f"'{answer}'", sql)
        route = (REPO / "frontend/app/api/events/route.ts").read_text()
        self.assertIn("'tour'", route)


class PacedSetupTests(unittest.TestCase):
    """Riipen Labs, Groups 20 to 24 (paced-2026-10): time spent in setup and
    the energy check-in (Group 23), a first resource "under 60 seconds", Day 1
    saves, the Day 14 active rate, where skippers went and setup reminders
    (Groups 20 and 24), journaling (Group 20), feature adoption by week and
    ages in the waitlist form's bands (Group 22), and Start here's optional
    questions (Group 21)."""

    def _ev(self, visitor, event, at, step=None, user=None, version=V):
        return {**ev(visitor, event, at, step=step, version=version), "user_id": user}

    def signups(self, n, at="2026-10-01T10:00:00+00:00"):
        return [self._ev(f"v{i}", "signup_complete", at, user=f"u{i}") for i in range(n)]

    def test_setup_time_by_version(self):
        old, events = "express-2026-10", []
        for i in range(5):   # express-2026-10: 2, 4, 6, 8 and 10 minutes
            events += [self._ev(f"e{i}", "onboarding_step_view", "2026-10-05T10:00:00+00:00", "about", version=old),
                       self._ev(f"e{i}", "onboarding_complete", f"2026-10-05T10:{2 * i + 2:02d}:00+00:00", version=old)]
        for i in range(3):   # paced: three finished in 3 minutes
            events += [self._ev(f"p{i}", "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about"),
                       self._ev(f"p{i}", "onboarding_step_view", "2026-10-12T10:01:00+00:00", "goalsAndDreams"),
                       self._ev(f"p{i}", "onboarding_complete", "2026-10-12T10:03:00+00:00")]
        events += [self._ev("p9", "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about"),   # not finished
                   self._ev("q", "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about", version="qa-x"),
                   self._ev("q", "onboarding_complete", "2026-10-12T10:30:00+00:00", version="qa-x")]
        rows = summarize_setup_time(events)
        self.assertEqual(rows, [{"version": old, "finished": 5, "median_minutes": 6.0},
                                {"version": V, "finished": 3, "median_minutes": 3.0}])
        text = render_setup_time(rows)
        self.assertRegex(text, r"express-2026-10 +5 +6 min")
        paced = next(l for l in text.splitlines() if l.strip().startswith(V))
        self.assertIn("<5", paced)
        self.assertNotIn("min", paced)

    def test_energy_check_in_by_last_answer(self):
        events = []
        for i in range(5):   # low energy, after first saying plenty; four finish, in 3 minutes
            v, u = f"l{i}", f"ul{i}"
            events += [self._ev(v, "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about", user=u),
                       self._ev(v, "setup_energy", "2026-10-12T10:00:10+00:00", "plenty", user=u),
                       self._ev(v, "setup_energy", "2026-10-12T10:00:20+00:00", "low", user=u)]
            if i < 4:
                events.append(self._ev(v, "onboarding_complete", "2026-10-12T10:03:00+00:00", user=u))
        events += [self._ev("s0", "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about", user="us0"),
                   self._ev("s0", "setup_energy", "2026-10-12T10:00:10+00:00", "some", user="us0")]
        for i in range(6):   # saw setup and did not answer; three finish, in 10 minutes
            v, u = f"n{i}", f"un{i}"
            events.append(self._ev(v, "onboarding_step_view", "2026-10-12T10:00:00+00:00", "about", user=u))
            if i < 3:
                events.append(self._ev(v, "onboarding_complete", "2026-10-12T10:10:00+00:00", user=u))
        # Setup in a version that did not ask is not "didn't answer" (--version all).
        events.append(self._ev("old", "onboarding_step_view", "2026-10-05T10:00:00+00:00", "about", version="express-2026-10"))
        events.append(self._ev("x", "landing_view", "2026-10-12T10:00:00+00:00"))   # never saw setup
        s = summarize_energy(compute_funnel(events, "all")["people"])
        self.assertEqual(s["low"], {"people": 5, "finished": 4, "median_minutes": 3.0})
        self.assertEqual((s["some"]["people"], s["plenty"]["people"]), (1, 0))
        self.assertEqual(s[NO_ENERGY], {"people": 6, "finished": 3, "median_minutes": 10.0})
        rows = {label: next(l for l in render_energy(s).splitlines() if l.strip().startswith(label))
                for label in ("low energy", "some energy", "plenty of energy", "didn't answer")}
        self.assertEqual(rows["low energy"].split()[-4:], ["5", "80%", "3", "min"])
        self.assertEqual(rows["didn't answer"].split()[-4:], ["6", "50%", "10", "min"])
        self.assertEqual(rows["some energy"].split()[-3:], ["<5", "-", "-"])
        self.assertEqual(rows["plenty of energy"].split()[-3:], ["0", "-", "-"])

    def test_time_to_a_first_resource(self):
        signup = "2026-10-12T10:00:00+00:00"
        events = [self._ev(v, "signup_complete", signup, user=f"u{v}") for v in "abcdefg"]
        events += [
            # a: a starter resource at 20 s, sent without the session: found by this browser
            self._ev("a", "start_open", "2026-10-12T10:00:20+00:00", "self.services.therapists"),
            # b: a first place in ResourceHub at 40 s, from ResourceHub's own browser id: found by the account
            self._ev("rh-b", "rh_first_resource", "2026-10-12T10:00:40+00:00", "browse", user="ub", version="rh-3step-2026-10"),
            # c: the calendar is not a resource; the starter kits at 90 s are
            self._ev("c", "feature_use", "2026-10-12T10:00:10+00:00", "calendar", user="uc"),
            self._ev("c", "feature_use", "2026-10-12T10:01:30+00:00", "kits", user="uc"),
            # d: ResourceHub at 30 s, then a starter resource
            self._ev("d", "feature_use", "2026-10-12T10:00:30+00:00", "resourcehub", user="ud"),
            self._ev("d", "start_open", "2026-10-12T10:05:00+00:00", "self.services.therapists", user="ud"),
            self._ev("e", "start_open", "2026-10-12T10:00:50+00:00", "self.services.therapists", user="ue"),
            # f: only before signing up; g: only test traffic; zz: someone else's browser
            self._ev("f", "start_open", "2026-10-12T09:59:00+00:00", "self.services.therapists"),
            self._ev("g", "feature_use", "2026-10-12T10:00:05+00:00", "resourcehub", user="ug", version="qa-x"),
            self._ev("zz", "start_open", "2026-10-12T10:00:05+00:00", "self.services.therapists"),
        ]
        s = summarize_first_resource(compute_funnel(events)["people"], events)
        self.assertEqual(s, {"accounts": 7, "reached": 5, "median_s": 40.0, "under_target": 4})
        text = render_first_resource(s)
        self.assertRegex(text, r"reached a resource +5   \(71% of accounts\), median 40 s after sign-up")
        self.assertRegex(text, r"in under 60 seconds +<5\n")
        self.assertNotIn("of those who reached one", text)
        # Everyone under a minute: shares of accounts and of those who reached one.
        fast = dict(s, under_target=5, median_s=30.0)
        self.assertIn("(71% of accounts, 100% of those who reached one)", render_first_resource(fast))
        self.assertRegex(render_first_resource(dict(s, accounts=3)), r"accounts +<5")

    def test_saved_a_resource_on_the_first_day(self):
        saves = {f"u{i}": "2026-10-01T22:00:00+00:00" for i in range(5)}    # 12 hours after
        saves["u5"] = "2026-10-02T11:00:00+00:00"                           # 25 hours: the first week only
        r = summarize_return_loop(compute_funnel(self.signups(6))["people"], {}, set(), saves)
        self.assertEqual((r["saved_first_day"], r["saved_first_week"]), (5, 6))
        text = render_return_loop(r)
        self.assertIn("saved a resource within 24 hours       5   (83%)", text)
        self.assertIn("saved a resource in their first week   6   (100%)", text)

    def test_where_people_who_skipped_setup_went(self):
        users = ([{"user_metadata": {"setup_skipped": True, "setup_skipped_to": "resources"}}] * 6
                 + [{"user_metadata": {"setup_skipped": True, "setup_skipped_to": "path"}}] * 2
                 + [{"user_metadata": {"setup_skipped": True}}] * 2           # before it was recorded: the path
                 + [{"user_metadata": {"setup_skipped_to": "resources"}}])    # did not skip
        s = summarize_skips(users)
        self.assertEqual((s["skipped"], s["to_resources"], s["to_path"]), (10, 6, 4))
        text = render_skips(s)
        self.assertIn("went to resources                  6 (60%)", text)
        self.assertIn("went to their path                 4 (40%)", text)
        few = render_skips(summarize_skips(users[:3]))
        self.assertIn("skipped setup                      <5", few)
        self.assertNotIn("went to", few)

    def test_still_using_after_two_weeks(self):
        from datetime import datetime, timezone
        now = datetime(2026, 10, 30, 12, tzinfo=timezone.utc)
        events = self.signups(6) + [
            self._ev("v0", "app_open", "2026-10-15T09:00:00+00:00", user="u0"),                         # day 14
            self._ev("v1", "app_open", "2026-10-20T09:00:00+00:00", user="u1"),
            self._ev("v2", "app_open", "2026-10-29T09:00:00+00:00", user="u2", version="next-2026-11"),  # a later version
            self._ev("phone", "app_open", "2026-10-25T09:00:00+00:00", user="u3"),                      # another browser
            self._ev("v4", "app_open", "2026-10-16T09:00:00+00:00"),                                    # no session: this browser
            self._ev("v5", "app_open", "2026-10-14T23:00:00+00:00", user="u5"),                         # day 13: not yet
            self._ev("new", "signup_complete", "2026-10-20T10:00:00+00:00", user="un"),                  # 10 days old: left out
            self._ev("new", "app_open", "2026-10-29T10:00:00+00:00", user="un"),
            self._ev("v5", "app_open", "2026-10-20T09:00:00+00:00", user="u5", version="qa-x"),         # test traffic
        ]
        s = summarize_still_using(compute_funnel(events)["people"], events, now)
        self.assertEqual(s, {"accounts": 6, "active": 5})
        self.assertRegex(render_still_using(s), r"opened the app on day 14 or later +5   \(83%\)")
        few = summarize_still_using(compute_funnel(events[:3])["people"], events[:3], now)
        self.assertRegex(render_still_using(few), r"accounts at least 14 days old +<5")

    def test_setup_reminders_sequence_and_one_email(self):
        asked = "2026-10-01T10:05:00+00:00"
        d1, d3, d7 = "2026-10-01T13:05:00+00:00", "2026-10-04T13:00:00+00:00", "2026-10-08T13:00:00+00:00"

        def sequence(sends, **more):
            return {"setupReminder": {"requestedAt": asked, "timeZone": "America/Toronto", "plan": "sequence",
                                      "audience": "child", "sends": sends, **more}}
        prefs = {
            "u0": sequence([d1, d3], clickedAt="2026-10-04T14:00:00+00:00", snoozes=1, snoozeUntil="2026-10-11"),
            "u1": sequence([d1, d3, d7], stoppedAt="2026-10-08T15:00:00+00:00"),
            "u2": sequence([], snoozes=0),
            "u3": sequence([d1]),
            "u4": sequence([d1, d3]),
            # The first version: one email, sentAt when it went, no plan.
            "u5": {"setupReminder": {"requestedAt": asked, "timeZone": "America/Toronto", "sentAt": "2026-10-02T13:00:00+00:00"}},
            "u6": {"setupReminder": {"requestedAt": asked, "timeZone": "America/Toronto", "closedAt": "2026-10-02T13:00:00+00:00"}},
            "u7": {"setupReminder": None},                                   # asked, then cancelled
        }
        events = self.signups(8) + [
            self._ev("phone", "onboarding_complete", "2026-10-04T15:00:00+00:00", user="u0"),   # after an email, on a phone
            self._ev("v3", "onboarding_complete", "2026-10-01T12:00:00+00:00", user="u3"),      # before the first email
            self._ev("v5", "onboarding_complete", "2026-10-03T09:00:00+00:00", user="u5"),      # after the one email
            self._ev("v4", "onboarding_complete", "2026-10-05T09:00:00+00:00", user="u4", version="qa-x"),
        ]
        people = compute_funnel(events)["people"]
        r = summarize_setup_reminders(people, prefs, events)
        self.assertEqual(r, {"asked": 7, "sequence": 5, "one_email": 2, "emails": 9, "emailed": 5,
                             "clicked": 1, "snoozed": 1, "stopped": 1, "finished_after": 2})
        text = render_setup_reminders(r)
        self.assertIn("asked for them                   7: up to three emails 5, one email (the first version) <5", text)
        self.assertIn("emails sent                      9, to 5 people", text)
        self.assertIn("finished setup after an email    <5", text)
        self.assertNotIn("%", text)
        old = summarize_setup_reminders(people, {"u5": prefs["u5"]}, events)
        self.assertEqual((old["asked"], old["one_email"], old["emails"], old["finished_after"]), (1, 1, 1, 1))
        self.assertIn("asked for them                   <5", render_setup_reminders(old))

    def test_ages_in_the_waitlist_forms_bands(self):
        from datetime import date

        def account(app=None, user=None, test=False):
            return {"app_metadata": {"date_of_birth": app} if app else {},
                    "user_metadata": {"date_of_birth": user} if user else {}, "test": test}
        users = ([account("2000-01-01")] * 4
                 + [account("1999-05-05", user="1960-01-01")]   # the server's copy counts: 27
                 + [account("2004-10-12")]                      # 22 today
                 + [account(user="2004-10-13")]                 # an older account; 21 until tomorrow
                 + [account("1971-10-12")]                      # 55: 46-55
                 + [account("1970-10-11")]                      # 56: 55+
                 + [account("2015-06-01")]                      # made by a parent for a child
                 + [account(), account("01/02/1990"), account("2030-01-01")]
                 + [account("1990-01-01", test=True)])          # team, test or synthetic: left out
        c = summarize_ages(users, date(2026, 10, 12))
        self.assertEqual(dict(c), {"25-35": 5, "18-24": 2, "46-55": 1, "55+": 1, "under 18": 1, "not known": 3})
        text = render_ages(c)
        self.assertIn("13 accounts", text)
        self.assertRegex(text, r"\n  25-35 +5  \(38%\)")
        self.assertRegex(text, r"\n  18-24 +<5  \(-\)")
        self.assertRegex(text, r"\n  36-45 +0  \(-\)")
        self.assertRegex(text, r"\n  not known +<5  \(-\)")

    def test_feature_use_by_week_after_sign_up(self):
        from datetime import datetime, timezone
        events = []
        for i in range(6):   # signed up on 1 October; all opened the calendar in their first week
            v, u = f"v{i}", f"u{i}"
            events += [self._ev(v, "signup_complete", "2026-10-01T10:00:00+00:00", user=u),
                       self._ev(v, "feature_use", "2026-10-01T11:00:00+00:00", "calendar", user=u),
                       self._ev(v, "feature_use", "2026-10-07T11:00:00+00:00", "calendar", user=u)]   # day 6: week 1
        events += [self._ev("v0", "feature_use", "2026-10-08T09:00:00+00:00", "journal", user="u0"),       # day 7: week 2
                   self._ev("tablet", "feature_use", "2026-10-23T09:00:00+00:00", "journal", user="u1"),   # week 4, another browser
                   self._ev("v2", "feature_use", "2026-10-29T09:00:00+00:00", "journal", user="u2"),       # day 28: after week 4
                   self._ev("v3", "feature_use", "2026-09-30T09:00:00+00:00", "kits", user="u3"),          # before sign-up
                   self._ev("v3", "feature_use", "2026-10-02T09:00:00+00:00", "goal_helper", user="u3"),   # an action, not a part
                   self._ev("late", "signup_complete", "2026-10-20T10:00:00+00:00", user="ul")]            # 10 days before now
        s = summarize_feature_weeks(compute_funnel(events)["people"], events, datetime(2026, 10, 30, tzinfo=timezone.utc))
        self.assertEqual(s["reached"], [7, 7, 6, 6])
        self.assertEqual(s["areas"], {"calendar": [6, 0, 0, 0], "journal": [0, 1, 0, 1]})
        text = render_feature_weeks(s)
        calendar = next(l for l in text.splitlines() if l.strip().startswith("Calendar"))
        self.assertEqual(calendar.split()[1:], ["6", "0", "0", "0"])
        journal = next(l for l in text.splitlines() if l.strip().startswith("Journal"))
        self.assertEqual(journal.split()[1:], ["0", "<5", "0", "<5"])
        self.assertNotIn("Starter kits", text)

    def test_start_here_optional_questions(self):
        events = [ev(f"s{i}", "start_pathway", "2026-10-12T10:00:00+00:00", step="child.services") for i in range(6)]
        events += [ev(f"s{i}", "start_refine", "2026-10-12T10:02:00+00:00", step="where.ontario") for i in range(5)]
        events += [ev("s0", "start_refine", "2026-10-12T10:03:00+00:00", step="soon.today"),
                   ev("s0", "start_refine", "2026-10-12T10:04:00+00:00", step="soon.week"),    # changed: the last answer counts
                   ev("s1", "start_refine", "2026-10-12T10:03:00+00:00", step="where.mars"),   # not an answer
                   ev("q", "start_pathway", "2026-10-12T10:00:00+00:00", step="self.learn", version="qa-x"),
                   ev("q", "start_refine", "2026-10-12T10:01:00+00:00", step="how.read", version="qa-x")]
        s = summarize_start_refine(events)
        self.assertEqual((s["pathway"], s["answered"]), (6, 5))
        self.assertEqual(dict(s["answers"]), {"where.ontario": 5, "soon.week": 1})
        text = render_start_refine(s)
        self.assertIn("answered at least one            5   (83% of those who reached a pathway)", text)
        self.assertIn("Ontario 5 (100%), elsewhere in Canada 0, outside Canada 0", text)
        self.assertIn("today 0, this week <5, just exploring 0", text)
        self.assertIn("answered at least one            <5", render_start_refine(summarize_start_refine(events[:7])))

    def test_journal_entries_in_the_first_two_weeks(self):
        entries = ([{"user_id": f"u{i}", "created_at": "2026-10-03T10:00:00+00:00"} for i in range(5)]   # day 2
                   + [{"user_id": "u0", "created_at": "2026-10-04T10:00:00+00:00"},
                      {"user_id": "u5", "created_at": "2026-10-20T10:00:00+00:00"},              # day 19: in all only
                      {"user_id": "someone-else", "created_at": "2026-10-03T10:00:00+00:00"}])   # not in this report
        j = summarize_journal(compute_funnel(self.signups(6))["people"], entries)
        self.assertEqual(j, {"accounts": 6, "wrote_14d": 5, "entries": 7})
        text = render_journal(j)
        self.assertIn("wrote an entry in their first 14 days   5   (83%)", text)
        self.assertIn("entries these accounts have written     7", text)
        few = render_journal(summarize_journal(compute_funnel(self.signups(2))["people"], entries))
        self.assertIn("accounts                                <5", few)
        self.assertNotIn("%", few)

    def test_answers_match_the_app_and_the_database(self):
        funnel = (REPO / "frontend/lib/funnel.ts").read_text()
        self.assertIn("SETUP_ENERGY_IDS = [" + ", ".join(f"'{key}'" for key, _ in SETUP_ENERGY) + "]", funnel)
        for question, _, answers in START_REFINE:
            self.assertIn(f"{question}\\.({'|'.join(a for a, _ in answers)})", funnel)
        route = (REPO / "frontend/app/api/events/route.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_paced_setup.sql").read_text()
        for event in ("setup_energy", "start_refine"):
            self.assertIn(f"'{event}'", route)
            self.assertIn(f"'{event}'", sql)


if __name__ == "__main__":
    unittest.main()


class ClearVersionTests(unittest.TestCase):
    """Riipen Labs, Groups 15 to 19 (clear-2026-10): success markers for the
    first two weeks by who people are here for and the day 1, 7 and 14
    emails (Group 15), display choices (Group 16), leaving after the first
    page (Group 18), ADHD against autism and pages not found (Group 19)."""

    def _ev(self, visitor, event, at, step=None, user=None, channel=None, version=V):
        return {**ev(visitor, event, at, step=step, channel=channel, version=version), "user_id": user}

    def test_success_markers_by_who_people_are_here_for(self):
        events = []
        signup = "2026-10-01T10:00:00+00:00"
        for i in range(6):
            v, u = f"s{i}", f"us{i}"
            events.append(self._ev(v, "signup_complete", signup, user=u))
            if i < 3:   # something useful on day 1
                events.append(self._ev(v, "feature_use", "2026-10-01T10:05:00+00:00", "milestones", user=u))
            if i < 4:   # back on two later days in week 1
                events += [self._ev(v, "app_open", "2026-10-02T09:00:00+00:00", user=u),
                           self._ev(v, "app_open", "2026-10-05T09:00:00+00:00", user=u)]
            if i == 4:  # back on one later day only
                events.append(self._ev(v, "app_open", "2026-10-03T09:00:00+00:00", user=u))
            if i < 2:   # and again in week 2
                events.append(self._ev(v, "app_open", "2026-10-12T09:00:00+00:00", user=u))
        funnel = compute_funnel(events, audience_by_user={f"us{i}": "self" for i in range(6)})
        saves = {"us5": "2026-10-01T20:00:00+00:00"}   # a save within a day counts for day 1
        now = _ts("2026-10-20T10:00:00+00:00")
        s = summarize_success_markers(funnel["people"], events, saves, now=now)
        g = s[AUDIENCE_LABELS["self"]]
        self.assertEqual((g["people"], g["day1"], g["week1_people"], g["week1"], g["week2_people"], g["week2"]),
                         (6, 4, 6, 4, 6, 2))
        text = render_success_markers(s, shared_links=7, share_presses=3)
        self.assertRegex(text, r"myself +6 +4 \(67%\) +4 \(67%\) +2 \(33%\)")
        self.assertIn("utm_source=share): 7", text)
        self.assertIn("Share this list in Start here: <5", text)

    def test_weeks_count_only_for_accounts_old_enough(self):
        events = [self._ev(f"n{i}", "signup_complete", "2026-10-15T10:00:00+00:00", user=f"un{i}") for i in range(5)]
        funnel = compute_funnel(events, audience_by_user={f"un{i}": "child" for i in range(5)})
        s = summarize_success_markers(funnel["people"], events, now=_ts("2026-10-20T10:00:00+00:00"))
        g = s[AUDIENCE_LABELS["child"]]
        self.assertEqual((g["week1_people"], g["week2_people"]), (0, 0))
        self.assertIn("<5 old", render_success_markers(s))

    def test_small_groups_are_hidden(self):
        events = [self._ev("a", "signup_complete", "2026-10-01T10:00:00+00:00", user="ua")]
        funnel = compute_funnel(events, audience_by_user={"ua": "ally"})
        text = render_success_markers(summarize_success_markers(funnel["people"], events))
        row = next(l for l in text.splitlines() if l.strip().startswith(AUDIENCE_LABELS["ally"]))
        self.assertIn("<5", row)
        self.assertNotIn("%", row)

    def test_display_choices_count_browsers(self):
        events = [self._ev(f"d{i}", "feature_use", "2026-10-12T10:00:00+00:00", "display_soft") for i in range(6)]
        events += [self._ev("d0", "feature_use", "2026-10-13T10:00:00+00:00", "display_soft"),   # same browser
                   self._ev("d1", "feature_use", "2026-10-12T10:00:00+00:00", "display_dark"),
                   self._ev("x", "feature_use", "2026-10-12T10:00:00+00:00", "milestones")]
        d = summarize_display_choices(events)
        self.assertEqual(d["people"], 6)
        self.assertEqual(d["by_choice"], {"display_soft": 6, "display_dark": 1})
        text = render_display_choices(d)
        self.assertRegex(text, r"softer \(was Soft colours\) +6 +\(100%\)")
        self.assertRegex(text, r"Dark +<5")
        self.assertIn("display_view_full", {k for k, _ in DISPLAY_CHOICES})

    def test_display_choices_match_the_app(self):
        # Every choice the app can send (lib/funnel.ts) has a line here, and
        # nothing here is a choice the app no longer sends.
        ts = (REPO / "frontend/lib/funnel.ts").read_text()
        block = ts.split("export const DISPLAY_CHOICE_IDS = [", 1)[1].split("] as const", 1)[0]
        sent = set(re.findall(r"'(display_[a-z_]+)'", block))
        self.assertEqual(sent, {k for k, _ in DISPLAY_CHOICES})
        self.assertIn("display_theme_earthy", sent)

    def test_norm_groups(self):
        self.assertEqual(norm_group(["Autism"]), "autism")
        self.assertEqual(norm_group(["ADHD", "Anxiety"]), "adhd")
        self.assertEqual(norm_group(["AuDHD"]), "both")
        self.assertEqual(norm_group(["Autism Spectrum Disorder", "ADHD"]), "both")
        self.assertEqual(norm_group(["Anxiety", "Newcomer"]), "other")
        self.assertEqual(norm_group(["Prefer not to share"]), "none")
        self.assertEqual(norm_group([]), "none")

    def test_by_norms_compares_adhd_and_autism(self):
        events, norms = [], {}
        for i in range(5):
            events += [self._ev(f"a{i}", "signup_complete", "2026-10-01T10:00:00+00:00", user=f"ua{i}"),
                       self._ev(f"a{i}", "onboarding_complete", "2026-10-01T10:03:00+00:00", user=f"ua{i}")]
            norms[f"ua{i}"] = ["Autism"]
        events.append(self._ev("h", "signup_complete", "2026-10-01T10:00:00+00:00", user="uh"))
        norms["uh"] = ["ADHD"]
        funnel = compute_funnel(events)
        groups = summarize_by_norms(funnel["people"], norms)
        self.assertEqual((groups["autism"]["accounts"], groups["autism"]["finished"]), (5, 5))
        self.assertEqual(groups["adhd"]["accounts"], 1)
        text = render_by_norms(groups)
        self.assertRegex(text, r"autism +5 +100%")
        adhd = next(l for l in text.splitlines() if l.strip().startswith("ADHD"))
        self.assertIn("<5", adhd)

    def test_left_after_the_first_page(self):
        events = [self._ev(f"t{i}", "landing_view", "2026-10-12T10:00:00+00:00", channel="tiktok") for i in range(6)]
        events += [self._ev("t0", "start_role", "2026-10-12T10:01:00+00:00", "self", channel="tiktok"),
                   self._ev("t1", "landing_view", "2026-10-12T10:02:00+00:00", channel="tiktok"),   # a reload
                   self._ev("z", "signup_view", "2026-10-12T10:00:00+00:00")]                      # no first page
        s = summarize_first_page_leavers(events)
        self.assertEqual(s, {"tiktok": {"visitors": 6, "left": 5}})
        self.assertRegex(render_first_page_leavers(s), r"tiktok +6 +5 \(83%\)")

    def test_pages_not_found(self):
        events = [self._ev("n", "feature_use", "2026-10-12T10:00:00+00:00", "not_found"),
                  self._ev("n", "feature_use", "2026-10-13T10:00:00+00:00", "not_found"),
                  self._ev("m", "feature_use", "2026-10-13T10:00:00+00:00", "not_found")]
        s = summarize_not_found(events)
        self.assertEqual(s, {"times": 3, "browsers": 2})
        self.assertIn("<5", render_not_found(s))

    def test_first_weeks_emails(self):
        events = [self._ev(f"f{i}", "signup_complete", "2026-10-01T10:00:00+00:00", user=f"uf{i}") for i in range(7)]
        funnel = compute_funnel(events)
        prefs = {f"uf{i}": {"firstWeeks": {"consent": "yes", "sent": {"day1": "x", **({"day7": "y"} if i < 5 else {})},
                                           **({"clicked": "z"} if i < 2 else {})}} for i in range(6)}
        prefs["uf6"] = {"firstWeeks": {"enabled": True}}   # no consent recorded: not counted
        s = summarize_first_weeks(funnel["people"], prefs)
        self.assertEqual((s["accounts"], s["on"], s["sent_1"], s["sent_7"], s["sent_14"], s["clicked"]), (7, 6, 6, 5, 0, 2))
        text = render_first_weeks(s)
        self.assertRegex(text, r"asked for them +6")
        self.assertRegex(text, r"opened a link in one +<5")


class DayThreeCheckinTests(unittest.TestCase):
    """Group 12's day-3 question (STEP 76), and day 7's usefulness kept apart."""

    ROWS = [
        {"user_id": "a", "kind": "early", "reason": "going_fine", "usefulness": None, "comment": None},
        {"user_id": "b", "kind": "early", "reason": "too_much", "usefulness": None, "comment": "a lot at once"},
        # Before STEP 76: kept as text on a usefulness check-in.
        {"user_id": "c", "kind": "usefulness", "reason": None, "usefulness": None,
         "comment": EARLY_PREFIX + "I’m not sure what to do next. Where do I start?"},
        {"user_id": "d", "kind": "usefulness", "reason": None, "usefulness": "very", "comment": None},
    ]

    def test_counts_day_three_and_keeps_it_out_of_usefulness(self):
        c = summarize_checkins(self.ROWS)
        self.assertEqual(c["day3"], 3)
        self.assertEqual(dict(c["day3_reasons"]), {"going_fine": 1, "too_much": 1, "unclear_next": 1})
        self.assertEqual(c["useful"], 1)
        self.assertEqual(dict(c["usefulness"]), {"very": 1})
        text = render_checkins(c, show_comments=False)
        self.assertIn("Day 3: how is it going?", text)
        self.assertRegex(text, r"I’m not sure what to do next +1")
        self.assertIn("from day 7", text)

    def test_day_three_answers_match_the_app_and_the_migration(self):
        ts = (REPO / "frontend/lib/checkin.ts").read_text()
        sql = (REPO / "backend/database/migrations/2026_early_checkin.sql").read_text()
        route = (REPO / "frontend/app/api/checkin/route.ts").read_text()
        for key, label in EARLY_REASONS:
            # Same id and the same words, since an answer kept as text is read back by its label.
            self.assertIn(f"{{ id: '{key}', label: '{label}' }}", ts)
            self.assertIn(f"'{key}'", sql)
        self.assertIn("'early'", sql)
        self.assertIn(f"`{EARLY_PREFIX}", route)


class GuidedVersionTests(unittest.TestCase):
    """Riipen Labs, Groups 8 to 14 (guided-2026-10): the look inside and the
    age of the person someone supports in Start here (Group 12)."""

    def _ev(self, visitor, event, at, step=None):
        return {"visitor_id": visitor, "user_id": None, "event": event, "step": step, "created_at": at,
                "onboarding_version": CURRENT_VERSION}

    def test_look_inside_counts_browsers_and_how_far_they_went(self):
        events = [self._ev(f"v{i}", "feature_use", "2026-10-15T10:00:00+00:00", "inside_step") for i in range(6)]
        events += [self._ev(f"v{i}", "feature_use", "2026-10-15T10:01:00+00:00", "inside_calendar") for i in range(5)]
        events += [self._ev(f"v{i}", "feature_use", "2026-10-15T10:02:00+00:00", "inside_resourcehub") for i in range(5)]
        events += [self._ev("v0", "feature_use", "2026-10-15T10:03:00+00:00", "inside_path"),
                   self._ev("x", "feature_use", "2026-10-15T10:03:00+00:00", "display_dark")]   # not the look inside
        d = summarize_look_inside(events)
        self.assertEqual(d["browsers"], 6)
        self.assertEqual(d["by_screen"], {"inside_path": 1, "inside_step": 6, "inside_calendar": 5, "inside_resourcehub": 5})
        # The first screen shows on its own, so five saw all four and one saw two.
        self.assertEqual(d["how_many"], {1: 0, 2: 1, 3: 0, 4: 5})
        text = render_look_inside(d)
        self.assertRegex(text, r"A step +6")
        self.assertIn("all 4: 5", text)

    def test_look_inside_screens_match_the_app(self):
        funnel = (REPO / "frontend/lib/funnel.ts").read_text()
        page = (REPO / "frontend/app/page.tsx").read_text()
        for key, _ in INSIDE_SCREENS:
            self.assertIn(f"'{key}'", funnel)
            self.assertIn(f"id: '{key.removeprefix('inside_')}'", page)

    def test_age_answers_are_counted(self):
        events = [self._ev(f"a{i}", "start_pathway", "2026-10-15T10:00:00+00:00", "child.services") for i in range(6)]
        events += [self._ev(f"a{i}", "start_refine", "2026-10-15T10:01:00+00:00", "age.6to12") for i in range(5)]
        events += [self._ev("a5", "start_refine", "2026-10-15T10:01:00+00:00", "age.adult")]
        s = summarize_start_refine(events)
        self.assertEqual(s["answered"], 6)
        self.assertEqual(s["answers"]["age.6to12"], 5)
        self.assertRegex(render_start_refine(s), r"Age of who they support: +under 6 0, 6 to 12 5 \(83%\), 13 to 17 0, 18 or older <5")

