"""Plans for someone the user supports (core/agents/path_planning_agent.py).

Riipen Labs, Group 24: a parent's goal for their child came back with roadmaps
about the parent's own career, because nothing told the model whose goal it
was. Run from backend/:  python -m unittest tests.test_path_planning_supporting -v
"""
import asyncio
import unittest
from unittest import mock

from core.agents import path_planning_agent as ppa
from core.agents.path_planning_agent import PathPlanningAgent, supported_person
from core.goal_steps import merge_goal
from core.output_quality import ensure_generation_quality
from core.path_storage import apply_adaptation

CAREER_TEMPLATES = {
    'Identify career interests and strengths', 'Research inclusive employers',
    'Build professional network', 'Develop interview strategies',
}


def run(coro):
    return asyncio.run(coro)


def agent():
    a = PathPlanningAgent()
    run(a.initialize())
    return a


class SupportedPersonTests(unittest.TestCase):
    def test_answers_that_plan_for_someone_else(self):
        self.assertEqual(supported_person('child'), 'their child')
        self.assertEqual(supported_person(' Work '), 'someone they teach, support or work with')
        for own in ('self', 'ally', 'unsure', '', None, 'something else'):
            self.assertIsNone(supported_person(own), own)


class TemplatePlanTests(unittest.TestCase):
    """With the model unavailable, the fallback templates are used."""

    def milestones(self, for_person):
        with mock.patch.object(ppa.llm, 'is_enabled', return_value=False):
            return run(agent()._generate_milestones_for_goal(
                goal='Get my son ready for grade 1', goal_idx=0, barriers=['Autism'],
                strategies=[], similar_patterns=[], for_person=for_person,
            ))

    def test_a_parents_plan_has_no_career_steps(self):
        ms = self.milestones('their child')
        names = {m['name'] for m in ms}
        self.assertFalse(names & CAREER_TEMPLATES, names & CAREER_TEMPLATES)
        self.assertIn('Talk with their teacher or school', names)
        self.assertEqual({m['dimension'] for m in ms}, {'education', 'workplace', 'relationships', 'health'})
        labels = {m['dimension']: m['dimensionLabel'] for m in ms}
        self.assertEqual(labels['workplace'], 'School, work & daily life')
        self.assertTrue(all(m.get('forPerson') == 'their child' for m in ms))

    def test_planning_for_yourself_is_unchanged(self):
        ms = self.milestones(None)
        names = {m['name'] for m in ms}
        self.assertTrue(names & CAREER_TEMPLATES)
        self.assertEqual({m['dimension']: m['dimensionLabel'] for m in ms}['workplace'], 'Workplace')
        self.assertFalse(any('forPerson' in m for m in ms))

    def test_regenerating_a_plan_does_not_inherit_steps_or_weekly_ticks(self):
        first, second = self.milestones(None), self.milestones('their child')
        self.assertTrue(first and second)
        self.assertTrue({m['id'] for m in first}.isdisjoint(m['id'] for m in second))
        self.assertEqual([m['id'].rsplit('_p', 1)[0] for m in first],
                         [m['id'].rsplit('_p', 1)[0] for m in second])
        planner = agent()
        with mock.patch.object(ppa.llm, 'is_enabled', return_value=False):
            a, b = (run(planner._generate_tasks_for_milestone(ms[0], [], helper_tricks=[]))
                    for ms in (first, second))
        self.assertTrue(a and b)
        self.assertTrue({t['id'] for t in a}.isdisjoint(t['id'] for t in b))
        self.assertTrue(all(t['milestoneId'] == second[0]['id'] and len(t['id'] + '~2026-12-24') <= 120 for t in b))

    def test_goal_merge_preserves_the_generation_across_tasks_choices_tools_and_adaptation(self):
        planner = agent()
        step = self.milestones(None)[0]
        old = step['id']
        with mock.patch.object(ppa.llm, 'is_enabled', return_value=False):
            tasks = run(planner._generate_tasks_for_milestone(step, [], helper_tricks=[]))
            step['recommendedChoices'] = run(planner._generate_recommended_choices(step, [], []))
        plan, _ = ensure_generation_quality({'milestones': [step], 'tasks': tasks}, [])
        base = {'races': [{'id': 'race_2', 'goal': 'Earlier', 'milestones': [{'id': 'milestone_g2_health_0'}]}]}
        saved = merge_goal(base, 'Study', plan, {'recommendations': {old: ['tool']}})
        result = {r['agentId']: r['result'] for r in saved['agentResponses']}
        nested = saved['races'][-1]['milestones'][0]
        new = old.replace('milestone_g0_', 'milestone_g3_')
        self.assertEqual(nested['id'], new)
        self.assertEqual(result['tool_recommendation']['recommendations'], {new: ['tool']})
        self.assertTrue(nested['tasks'] and nested['recommendedChoices'])
        self.assertEqual(nested['tasks'], result['path_planning']['tasks'])
        self.assertTrue(all(t['milestoneId'] == new and new in t['id'] for t in nested['tasks']))
        self.assertTrue(all(new in c['id'] for c in nested['recommendedChoices']))
        adapted, counts = apply_adaptation(saved, [{'id': new, 'name': 'Edited'}, {'id': old, 'name': 'Stale'}], [])
        self.assertEqual(counts['milestones_applied'], 1)
        self.assertEqual(adapted['races'][-1]['milestones'][0]['name'], 'Edited')
        self.assertEqual(adapted['races'][0], base['races'][0])
        self.assertEqual(step['id'], old)

    def test_quality_backfill_and_repaired_ids_cannot_transfer_progress(self):
        first, second = (ensure_generation_quality({}, [goal])[0] for goal in ('Study', 'Commute'))
        for key in ('milestones', 'tasks'):
            self.assertTrue(first[key] and second[key])
            self.assertTrue({r['id'] for r in first[key]}.isdisjoint(r['id'] for r in second[key]))
        raw = {'milestones': [{'name': 'Long ID', 'id': 'x' * 120}, {'name': 'Valid', 'id': 'valid'},
                              {'name': 'Duplicate', 'id': 'valid'}, {'name': 'Missing'}],
               'tasks': [{'milestoneId': 'valid', 'id': i, 'name': 'Find a contact'}
                         for i in ('saved', 'saved', '', 'a' * 110)]}
        repaired, _ = ensure_generation_quality(raw, [])
        again, _ = ensure_generation_quality(repaired, [])
        for key in ('milestones', 'tasks'):
            self.assertEqual(len({r['id'] for r in repaired[key]}), len(repaired[key]))
            self.assertEqual(again[key], repaired[key])
        self.assertEqual(repaired['tasks'][0]['id'], 'saved')
        self.assertTrue(all(len(t['id'] + '~2026-12-24') <= 120 for t in repaired['tasks']))


class PromptTests(unittest.TestCase):
    """What the model is told."""

    def capture(self, for_person):
        prompts = []

        async def fake_complete_json(system, user, **kwargs):
            prompts.append((system, user))
            if 'mini-roadmaps' in system:
                return {k: [f'{k} step {i}' for i in range(4)] for k in ('education', 'workplace', 'relationships', 'health')}
            return {}

        a = agent()
        with mock.patch.object(ppa.llm, 'is_enabled', return_value=True), \
                mock.patch.object(ppa.llm, 'complete_json', side_effect=fake_complete_json):
            ms = run(a._generate_milestones_for_goal(
                goal='Get my son ready for grade 1', goal_idx=0, barriers=[],
                strategies=[], similar_patterns=[], for_person=for_person,
            ))
            run(a._generate_tasks_batch(ms[:3], []))
        return prompts

    def test_every_prompt_says_who_the_plan_is_for(self):
        prompts = self.capture('their child')
        self.assertGreaterEqual(len(prompts), 3)  # roadmaps, descriptions, tasks
        for system, user in prompts:
            self.assertIn("planning for their child", system)
            self.assertIn("Never write about the user's own career", system)
            self.assertTrue(user.startswith('Planning for: their child'), user[:60])
        roadmap = prompts[0][0]
        self.assertIn('workplace = their day: school or work routines', roadmap)

    def test_planning_for_yourself_says_nothing_new(self):
        for system, user in self.capture(None):
            self.assertNotIn('planning for', system)
            self.assertNotIn('Planning for:', user)


class RecommendedChoicesTests(unittest.TestCase):
    """A step's choices carry no success rates or numbers of attempts: they were the same made-up figures on every
    milestone (bug audit, 17 November 2026, item 34). The order is as before."""

    def names(self, barriers):
        choices = run(PathPlanningAgent()._generate_recommended_choices({'id': 'm1'}, barriers, []))
        for choice in choices:
            self.assertNotIn('successPercentage', choice)
            self.assertNotIn('attempts', choice)
        return [c['name'] for c in choices]

    def test_no_made_up_numbers_and_the_same_order(self):
        community, structured, flexible = 'Community-Supported', 'Structured Approach', 'Flexible Sprint'
        self.assertEqual(self.names([]), [community, structured, flexible])
        self.assertEqual(self.names(['ADHD']), [flexible, community, structured])
        self.assertEqual(self.names(['Autism']), [structured, community, flexible])
        self.assertEqual(self.names(['ADHD', 'Autism']), [structured, flexible, community])
        self.assertEqual(self.names(['ADHD', 'Visible Minority']), [community, flexible, structured])

    def test_ids_are_kept(self):
        choices = run(PathPlanningAgent()._generate_recommended_choices({'id': 'm1'}, [], []))
        self.assertEqual(sorted(c['id'] for c in choices), ['choice_m1_1', 'choice_m1_2', 'choice_m1_3'])


if __name__ == '__main__':
    unittest.main()
