"""The lines under a step when the AI didn't write them. Run from backend/:  python -m unittest tests.test_step_lines -v"""
import asyncio
import copy
import unittest
from datetime import datetime, timedelta, timezone
from unittest import mock

from api.routes import paths
from core import child_accounts, llm, step_lines
from core.agents.path_planning_agent import PathPlanningAgent

OLD = ["Research and gather information", "Create action plan", "Take first small step", "Review and adjust approach",
       "Complete and celebrate"]


def tasks(mid, names, **extra):
    return [{"id": f"task_{mid}_{i}", "milestoneId": mid, "name": n, "description": f"Part {i + 1}", "status": "pending",
             "estimatedDuration": 20, **extra} for i, n in enumerate(names)]


def plan():
    """Two steps with the old fixed lines, one the AI wrote, one with starter lines, each kept in several places."""
    group, bus = "Join an ADHD support group", "Plan transport to campus"
    flat = (tasks("m1", [f"{o}: {group}" for o in OLD]) + tasks("m2", [f"{o}: {bus}" for o in OLD])
            + tasks("m3", ["Email the disability office", "Fill in page one", "Send it"])
            + tasks("m4", ["Write one line", "Find one thing", "Ten minutes", "What got in the way", "Next piece"], general=True))
    steps = [{"id": "m1", "name": group, "goal": "Meet people"}, {"id": "m2", "name": bus, "goal": "Finish my diploma"},
             {"id": "m3", "name": "Ask for accommodations"}, {"id": "m4", "name": "Try a small project"}]
    return {
        "userProfile": {"barrierTypes": ["ADHD"], "audience": "self"},
        "races": [{"milestones": [{**s, "tasks": [copy.deepcopy(t) for t in flat if t["milestoneId"] == s["id"]]} for s in steps]}],
        "agentResponses": [{"agentId": "path_planning", "result": {"milestones": steps, "tasks": flat}}],
        "schedule": [{"day": "Monday", "tasks": [dict(flat[0], startTime="10:00")]}],
        "scenarios": {"low": {"days": [{"tasks": [dict(flat[4])]}]}},
    }


def run(coro):
    return asyncio.run(coro)


class StarterLineTests(unittest.TestCase):
    def test_each_kind_of_step_gets_its_own_five_short_lines(self):
        names = ["Join a support group", "Plan transport to campus", "Ask for exam accommodations", "Find a therapist", "Apply for a bursary",
                 "Practise for a job interview", "Study for the biology exam", "Make a monthly budget", "Look for an apartment",
                 "Build a bedtime routine", "Email my advisor", "Try something new"]
        sets = [step_lines.starter_lines({"name": n}) for n in names]
        self.assertEqual(len({lines[0][0] for lines in sets}), len(names), "no two kinds share their lines")
        for lines in [*sets, step_lines._CHILD]:
            self.assertEqual(len(lines), 5)
            self.assertEqual(len({name for name, _, _ in lines}), 5)
            for name, about, minutes in lines:
                self.assertLessEqual(len(name.split()), 10, name)
                self.assertLessEqual(len(about), 90, about)
                self.assertTrue(5 <= minutes <= 30)
                self.assertNotRegex(name + about, "—|Research and gather|celebrate")

    def test_a_childs_account_is_never_sent_somewhere_alone(self):
        with child_accounts.noted(True):
            for name in ("Join a support group", "Plan transport to school"):
                lines = step_lines.starter_lines({"name": name})
                self.assertIn("adult you trust", lines[0][0])
                self.assertNotIn("Go once", str(lines))

    def test_the_planner_marks_them_and_never_the_ais(self):
        step = {"id": "m1", "name": "Join a support group", "goal": "Meet people"}
        with mock.patch.object(llm, "is_enabled", return_value=False):
            made = run(PathPlanningAgent()._generate_tasks_for_milestone(step, ["ADHD"], helper_tricks=[]))
        self.assertEqual([t["name"] for t in made], [line[0] for line in step_lines.starter_lines(step)])
        self.assertTrue(all(t["general"] is True and t["id"].startswith("task_m1_") for t in made))
        answered = [{"name": f"Do part {i}", "description": "Now.", "minutes": 10} for i in range(4)]
        made = run(PathPlanningAgent()._generate_tasks_for_milestone(step, ["ADHD"], helper_tricks=[], pregenerated=answered))
        self.assertEqual([t["name"] for t in made], ["Do part 0", "Do part 1", "Do part 2", "Do part 3"])
        self.assertFalse(any("general" in t for t in made))


class RewriteTests(unittest.TestCase):
    def ids(self, payload, **kw):
        return {s["id"]: len(s["tasks"]) for s in step_lines.unwritten(payload, **kw)}

    def test_only_lines_nobody_wrote_and_nobody_ticked(self):
        p = plan()
        self.assertEqual(self.ids(p, ai_on=False), {"m1": 5, "m2": 5}, "without the AI, only the old fixed lines")
        self.assertEqual(self.ids(p, ai_on=True), {"m1": 5, "m2": 5, "m4": 5})
        self.assertEqual(self.ids(p, ai_on=True, done={"task_m1_0", "task_m1_1"}), {"m1": 3, "m2": 5, "m4": 5})
        now = datetime.now(timezone.utc)
        p["stepLines"] = {"triedAt": now.isoformat()}
        self.assertEqual(self.ids(p, ai_on=True), {"m1": 5, "m2": 5}, "starter lines aren't asked about on every page view")
        p["stepLines"] = {"triedAt": (now - timedelta(minutes=11)).isoformat()}
        self.assertIn("m4", self.ids(p, ai_on=True))
        p["races"][0]["milestones"][0]["status"] = "completed"
        self.assertNotIn("m1", self.ids(p, ai_on=True))
        self.assertEqual(step_lines.unwritten({}, ai_on=True), [])

    def test_the_ais_words_reach_every_copy_and_nothing_else_moves(self):
        p = plan()
        before = copy.deepcopy(p)
        answer = {"milestones": {"0": {"tasks": [{"name": f"Group line {i}", "description": "One sentence.", "minutes": 45} for i in range(3)]}}}
        with mock.patch.object(llm, "is_enabled", return_value=True), \
             mock.patch.object(llm, "complete_json", new=mock.AsyncMock(return_value=answer)) as ask:
            steps = [s for s in step_lines.unwritten(p) if s["id"] == "m1"]
            lines = run(step_lines.write(p, steps))
        self.assertIn("ADHD", ask.await_args.kwargs["user"])
        out, changed = step_lines.apply(p, lines)
        self.assertEqual((changed, p), (5, before), "the plan passed in isn't touched")
        first = out["races"][0]["milestones"][0]["tasks"]
        starters = [line[0] for line in step_lines.starter_lines({"name": "Join an ADHD support group"})]
        self.assertEqual([t["name"] for t in first], ["Group line 0", "Group line 1", "Group line 2", starters[3], starters[4]])
        self.assertEqual([t.get("general", False) for t in first], [False, False, False, True, True])
        self.assertEqual({(t["status"], t["estimatedDuration"], t["milestoneId"]) for t in first}, {("pending", 20, "m1")})
        flat = out["agentResponses"][0]["result"]["tasks"]
        self.assertEqual([t["name"] for t in flat[:5]], [t["name"] for t in first])
        self.assertEqual((out["schedule"][0]["tasks"][0]["name"], out["schedule"][0]["tasks"][0]["startTime"]), ("Group line 0", "10:00"))
        self.assertEqual(out["scenarios"]["low"]["days"][0]["tasks"][0]["name"], starters[4])
        self.assertEqual(out["races"][0]["milestones"][1:], before["races"][0]["milestones"][1:])
        self.assertEqual(self.ids(out, ai_on=False), {"m2": 5})

    def test_a_step_partly_ticked_gets_the_lines_that_come_after(self):
        p = plan()
        answer = {"milestones": {"0": {"tasks": [{"name": f"Group line {i}", "description": "One sentence.", "minutes": 45} for i in range(4)]}}}
        with mock.patch.object(llm, "is_enabled", return_value=True), \
             mock.patch.object(llm, "complete_json", new=mock.AsyncMock(return_value=answer)):
            steps = [s for s in step_lines.unwritten(p, done={"task_m1_0", "task_m1_1"}) if s["id"] == "m1"]
            out, changed = step_lines.apply(p, run(step_lines.write(p, steps)))
        names = [t["name"] for t in out["races"][0]["milestones"][0]["tasks"]]
        self.assertEqual((changed, names[2:4]), (3, ["Group line 2", "Group line 3"]))
        self.assertEqual(names[4], step_lines.starter_lines({"name": "Join an ADHD support group"})[4][0])
        self.assertEqual(names[:2], [t["name"] for t in p["races"][0]["milestones"][0]["tasks"][:2]], "what they ticked stays as it was")

    def test_without_the_ai_the_repeated_lines_still_go(self):
        p = plan()
        with mock.patch.object(llm, "is_enabled", return_value=False):
            out, changed = step_lines.apply(p, run(step_lines.write(p, step_lines.unwritten(p))))
        self.assertEqual(changed, 10)
        self.assertNotRegex(str(out), "Complete and celebrate|Create action plan")
        self.assertEqual(self.ids(out, ai_on=False), {})

    def test_a_line_reworded_since_is_left_alone(self):
        p = plan()
        with mock.patch.object(llm, "is_enabled", return_value=False):
            lines = run(step_lines.write(p, step_lines.unwritten(p)))
        for t in (p["races"][0]["milestones"][0]["tasks"][0], p["agentResponses"][0]["result"]["tasks"][0], p["schedule"][0]["tasks"][0]):
            t["name"] = "My own words"
        out, changed = step_lines.apply(p, lines)
        self.assertEqual((changed, out["races"][0]["milestones"][0]["tasks"][0]["name"]), (9, "My own words"))


class RouteTests(unittest.TestCase):
    def ask(self, payload, done=None, saved=True):
        store = {"path_id": "p1", "payload": payload}

        def save(_user, _path, new):
            store["payload"] = new
            return saved

        ticked = mock.Mock(side_effect=done) if isinstance(done, Exception) else mock.Mock(return_value=done or set())
        with mock.patch.object(paths, "_active_row", return_value=store if payload else None), mock.patch.object(paths, "_ticked", ticked), \
             mock.patch.object(paths, "_save_payload", side_effect=save) as wrote, mock.patch.object(llm, "is_enabled", return_value=False):
            return run(paths.my_step_lines(None, caller_id="owner")), store["payload"], wrote.call_count

    def test_written_once_and_only_when_the_ticks_are_known(self):
        answer, payload, saves = self.ask(plan())
        self.assertEqual((answer, saves), ({"written": 10}, 1))
        self.assertNotIn("Complete and celebrate", str(payload))
        self.assertEqual(self.ask(payload)[0::2], ({"written": 0}, 0), "nothing left to write")
        self.assertEqual(self.ask(plan(), done=RuntimeError("no database"))[0::2], ({"written": 0}, 0))
        self.assertEqual(self.ask(plan(), saved=False)[0], {"written": 0})
        self.assertEqual(self.ask(None)[0::2], ({"written": 0}, 0))


if __name__ == "__main__":
    unittest.main()
