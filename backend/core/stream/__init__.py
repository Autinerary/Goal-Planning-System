"""
Stream: make sense of a message (api/routes/stream.py; docs/stream-2026-12.md).

Stream began as "Autinerary Stream", a prototype the Humber FAST team built for Autinerary (handed over on
23 August 2026): it explains the words in a message that may not mean what they say, turns a confusing message into
a list of what to do, and reads a chat screenshot into who said what and who feels what. This package is its thinking,
brought into Autinerary so it runs on the same model, safety check, No-AI switch and account as everything else:

  prompts.py       the instructions to the model, kept close to the team's
  spans.py         where each explained phrase is in the text (their span logic, made sturdier)
  plans.py         the task list, checked and tidied
  conversation.py  the screenshot's transcript and relationship map, checked and tidied
"""
