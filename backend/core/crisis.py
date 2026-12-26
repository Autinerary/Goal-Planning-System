"""Fixed safety guidance, usable without a model, a profile or a known location."""

IMMEDIATE = ("If you or someone else is in immediate danger, contact local emergency services "
             "where you are now.")
DIRECTORY = "You can choose your country at https://findahelpline.com/ to look for someone to talk to."
REGIONAL = "In Canada or the US, text or call 9-8-8 for crisis support, or call 911 for an emergency."
CARE_REPLY = (f"You don't have to work this out alone. {IMMEDIATE} {DIRECTORY} {REGIONAL} "
              "I'm here to keep going whenever you're ready.")

# The person's language, profile location or the subject of their search
# does not establish where they are right now.
CARE_INSTRUCTION = ("For immediate danger, direct them first to local emergency services where they are now. "
                    "For other support point them to Find A Helpline (https://findahelpline.com/). "
                    "Do not assume a location or invent contacts. Only if they say they are in Canada or the US, "
                    "you may mention texting or calling 9-8-8 for crisis support there.")