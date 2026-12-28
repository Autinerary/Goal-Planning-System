"""Two rules for the chats, with no AI in them.

1. Is this message asking the app to look something up (a service, a group, their saved picks), or what worked for other
   people? Only then does the app answer from its own records. Every other question goes to the model.
2. What a model may not state as fact: it has no directory, no saved picks and no other people's results. A sentence
   that names a provider, gives a link, a phone number or a price, or claims such a result is taken out. The rest of the
   answer stays.

frontend/lib/chatRules.ts has the same rules for answers written on a person's own device. Both are tested on the same
examples (tests/data/chat_rules.json).
"""
import re

_WHAT = (r"(?:services?|support(?: groups?)?|groups?|meet ?ups?|resources?|organi[sz]ations?|charit(?:y|ies)|providers?|therap(?:y|ies|ists?)|"
         r"counsel\w*|psycholog\w+|neuropsych\w+|neurologists?|psychiatr\w+|doctors?|physicians?|dentists?|dieti[ct]ians?|nutritionists?|clinics?|specialists?|"
         r"advocates?|lawyers?|legal aid|agenc(?:y|ies)|professionals?|coach(?:es|ing)?|tutors?|tutoring|"
         r"helplines?|hotlines?|pools?|librar(?:y|ies)|parks?|museums?|gyms?|playgrounds?|cent(?:re|er)s?|food (?:banks?|pantr(?:y|ies))|pantry|shelters?|housing|"
         r"camps?|programs?|programmes?|cinemas?|theatres?|zoos?|aquariums?|caf[eé]s?|restaurants?|listings?|places?|picks?|people (?:who|that|to)|someone (?:who|that|to))")
# “near me”, “in my city”, or “in” and a capital letter that isn't a day, a month, a subject or a part of an app.
_HERE = (r"(?:me|us|here|by|(?:my|our) (?:\w+ )?(?:area|city|town|home|place|neighbou?rhood|location)|(?!(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february|march|april|may\b|june|"
         r"july|august|september|october|november|december|settings|calendar|journal|path\b|hurtle|resourcehub|excel|google|word\b|notion|math|english|french|class|school)(?-i:[A-ZÀ-Þ])[\w’'-]+)")
_TOWN = r"(?!(?:it|this|that|the|my|an?|your|our|here|there|general|advance|case|order|time|bed|class|math|school|private|public|person|mind|one|two|half|front)\b)[a-zà-ÿ’'-]{3,}(?: [a-z’'-]+){0,2}\W*$"
_ADVICE = re.compile(
    r"\b(?:what (?:should|do|can|could|would|might) (?:i|we) (?:ask|say|tell|bring|expect|look|do|write|wear|know|need)|"
    r"what to (?:ask|say|tell|bring|expect|look|do|know)|why|"
    r"how (?:do|can|should|could|would|to|did)\b(?!.{0,14}\b(?:find|get|access|locate|reach|join)\b)|"
    r"(?:ways?|words?|tips?|questions?|ideas?|advice|script|reasons?|steps?|times?|courage) (?:to|for|about|on)|"
    r"help me (?:write|plan|prepare|ask|say|decide|choose|pick|understand|explain|practi[sc]e|draft|think|start|talk|tell|make|break)|"
    r"(?:talk|talking|speak|speaking|explain|say|tell|telling|ask|asking|call|calling|email|emailing|write|writing|see|seeing|saw|missed) (?:to |with )?my|"
    r"my (?:own )?(?:doctor|therapist|counsell?or|tutor|coach|psychologist|psychiatrist|group|appointment)s?)\b", re.I)
_ASKING = re.compile(
    rf"\b(?:find|show|list|recommend|suggest|locate|search(?:ing)? for|look(?:ing)? (?:for|up)|finding|point me to|send me|give me|get me)\b[^.?!:\n]{{0,70}}\b{_WHAT}\b|"
    rf"\b(?:are|is) there\b[^.?!\n]{{0,60}}\b{_WHAT}\b|\b(?:which|what)\b[^.?!\n]{{0,60}}\b{_WHAT}\b[^.?!\n]{{0,40}}\b(?:near|around|in|at|offers?|takes?|accepts?|speaks?|available|online|(?:can|could|will|would) help)\b|"
    rf"(?:^\W*any|\bdo you (?:know|have)(?: of)? (?:any|an?|some))\b[^.?!\n]{{0,60}}\b{_WHAT}\b|\bany\b[^.?!\n]{{0,40}}\b{_WHAT}\s*\?|"
    rf"^\W*which\b[^.?!\n]{{0,30}}\b{_WHAT} (?:has|have|are|is|do|does|can|will|allow)\b|\b(?:closest|nearest)\b[^.?!\n]{{0,30}}\b{_WHAT}\b|"
    rf"\bwhere(?:['’]?s| can| could| do| should| would| is| are)\b[^.?!\n]{{0,60}}\b(?:{_WHAT}|help|diagnos\w+|assess\w+)\b|\bwho (?:can|could|will|would) (?:help|support|assess|diagnose)\b|"
    rf"\bwho (?:offers|provides|does|runs|gives|treats)\b[^.?!\n]{{0,60}}\b(?:{_WHAT}|assess\w+|diagnos\w+|testing|tests)\b|\bwhat(?:['’]?s| is) (?:near|around|close to)\b|"
    rf"\bhow (?:do|can|could) (?:i|we) (?:find|get(?! (?:myself|to|better|ready|over|through|up|out))|access|reach|join)\b[^.?!\n]{{0,60}}\b{_WHAT}\b|"
    rf"(?:^\W*(?:hi\W+)?|(?<!do )(?<!if )(?<!should )(?<!think )\b(?:i|we) )(?:need|want|would like|am looking for|are looking for)(?: to (?:find|see|join|visit|book))? (?:a|an|some|any|free|low)\b[^.?!\n]{{0,60}}\b{_WHAT}\b(?! to\b)|"
    rf"\b(?:find|show me|list|recommend|locate|look(?:ing)? for|where(?:['’]?s| can| could| do| is| are)|need an?|(?:are|is) there)\b[^.?!:\n]{{0,80}}\b(?:near|around|in|at|close to) {_HERE}|"
    r"\bfind me (?:an?|some)\b[^.?!:\n]{0,40}\bfriendly\b|"
    # A city in small letters, at the end: “find me a quiet space in bristol”.
    rf"\b(?:find me|look(?:ing)? (?:for|up)|locate|need an?)\b[^.?!:\n]{{0,70}}\b(?:near|around|in) {_TOWN}|"
    rf"\b(?:{_WHAT}|help|diagnosis|assessment)\b[^.?!\n]{{0,40}}\b(?:near|around|in|at|close to) {_HERE}", re.I)
# A few words and a place, as in a search box: “autismo São Paulo Brasil”, “free therapy”.
_PHRASE = re.compile(r"^\W*(?:[\w’'+-]+[\s,/]+){0,9}[\w’'+-]+\W*$")
_TOPIC = re.compile(r"\b(?:autis\w+|adhd|tdah|audhd|dyslexi\w+|neurodiver\w+)\b(?=.*(?-i:\s[A-ZÀ-Þ][a-zà-ÿ]{2,}))|"
                    rf"\b{_WHAT}\b(?=.*(?-i:\s[A-ZÀ-Þ][a-zà-ÿ]{{2,}}))|\b(?:{_WHAT}|autis\w+|a[du]*hd|(?:sensory|autism|wheelchair|disability)[ -](?:friendly|accessible))\b.*\b(?:near|around|in) (?:me\b|{_TOWN})|"
                    r"\b(?:free|low.cost|affordable|local|online|adhd|autis\w+|student|youth|peer|parent|trauma|grief|lgbtq?\+?|black|indigenous|muslim)\b[\w\s-]{0,30}"
                    r"\b(?:therapy|therapists?|counsell?(?:ing|ors?)|support(?: groups?)?|groups?|services?|resources?|clinics?|coach(?:es|ing)?|assessments?)(?: (?:online|nearby|near me|please|today|now))*\W*$|"
                    rf"^\W*(?:[\w’'-]+ ){{0,3}}(?:{_WHAT}|apoio|apoyo|soutien) (?:for|para|pour|per|für)\b|"
                    r"^\W*(?:support groups?|therapists?|doctors?|(?:walk[ -]?in )?clinics?|tutors?|food banks?)\W*$", re.I)
_SAYING = re.compile(r"\b(?:i|i['’]m|im|my|me|we|is|are|was|were|am|do|does|did|have|has|had|should|will|feel|make|start|keep|and|but|because|or|vs|versus)\b", re.I)
_SAVED = re.compile(
    r"\b(?:(?:your|my|the|these|those|saved) (?:saved )?(?:picks|listings|suggestions|recommendations)|saved (?:\w+ )?(?:picks?|tools?|resources?|services?|listings?|list|items?|stuff|links?|places?|pros?|professionals?)|what (?:i|did i|have i|i have|i['’]ve) saved?|"
    r"show (?:me )?(?:my |the |all )*saved(?: lists?)?(?=\W*$)|(?:mes|mis|meus|minhas|meine|miei|mie)\b.{0,30}\b(?:enregistr[eé]e?s|guardad[oa]s|salv[oa]s|gespeichert\w*|salvat[ie])|"
    r"(?:which|what) (?:ones?|\d+|two|three|four|five|six|seven|eight|nine|ten|(?:services?|listings?|resources?|tools?)) did you (?:find|save|pick)|"
    r"(?:phone numbers?|websites?|web address|urls?|contact (?:details|info\w*)|opening hours) (?:for|of)|what(?:['’]s| is) (?:the|their|its) (?:phone|website|url|address)|"
    r"on resourcehub|in resourcehub|from resourcehub|resourcehub (?:listings?|search))\b(?! (?:for the week|are too))", re.I)
# The app's other languages: a request word, then a kind of help. “Help” alone only after “where” or “who”.
_ELSEWHERE = re.compile(
    r"\b(?:busco|buscar|encu[eé]ntra\w*|encontrar|recomi[eé]nda\w*|necesito un|hay|d[oó]nde|qui[eé]n(?:es)? puede)\b.{0,60}\b(?:apoyo|terapeutas?|terapia|psic[oó]log\w+|psiquiatr\w+|neur[oó]log\w+|m[eé]dic[oa]s?|doctor\w*|grupos?|servicios?|cl[ií]nicas?|banco de alimentos|bibliotecas?|piscinas?|parques?)\b|"
    r"\b(?:busco|encontrar|cherche|trouver|procur\w+|encontre|cerco|trovare|suche|finde)\b.{0,80}\b(?:en|em|no|na|à|a|in|près de|cerca de|perto de|vicino a) (?-i:[A-ZÀ-Þ])|"
    r"\b(?:d[oó]nde|qui[eé]n(?:es)?)\b.{0,40}\bayuda|\b(?:onde|quem)\b.{0,40}\bajuda|\b(?:o[uù]|qui)\b.{0,40}\baide|\b(?:dove|chi)\b.{0,40}\baiut|\b(?:wo|wer)\b.{0,40}\bhilf|"
    r"\b(?:cherche|trouver?|recommande\w*|besoin d[’'e]\s?un|o[uù]|y a.t.il|qui peut)\b.{0,60}\b(?:soutien|\w*th[eé]rapeutes?|psychiatres?|orthophonistes?|th[eé]rapie|psychologues?|m[eé]decins?|docteurs?|groupes?|services?|cliniques?|biblioth[eè]ques?|piscines?|parcs?)\b|"
    r"\b(?:procuro|encontrar|encontre|recomend\w+|preciso de um|onde|h[aá]|quem pode)\b.{0,60}\b(?:apoio|terapeutas?|terapia|psic[oó]log\w+|psiquiatr\w+|neurologist\w+|m[eé]dic[oa]s?|grupos?|servi[cç]os?|cl[ií]nicas?|bibliotecas?|piscinas?|parques?)\b|"
    r"\b(?:cerco|trovare|trova|consiglia\w*|ho bisogno di un|dove|c['’]è|ci sono|chi può)\b.{0,60}\b(?:sostegno|supporto|terapeut\w+|terapia|psicolog\w+|medic[oi]|dottor\w*|grupp[oi]|serviz\w+|clinic\w+|bibliotec\w+|piscin\w+|parc\w+|assistenza)\b|"
    r"\b(?:suche|finde|finden|empfiehl\w*|empfehlen|brauche ein\w*(?! (?:satz|plan|rat|tipp))|wo|gibt es|wer kann)\b.{0,60}\b(?:unterst[uü]tzung|therapeut\w*|therapie|psycholog\w*|psychiater\w*|diagnose|\w*beratungs?\w*|arzt|[aä]rzt\w*|\w*gruppen?|dienste?|klinik\w*|bibliothek\w*|schwimmb\w+|parks?)\b|"
    r"\b(?:apoyo|apoio|soutien|aide|sostegno|assistenza|unterst[uü]tzung|hilfe|servicios?|servi[cç]os?|psychologue|psic[oó]log[oa]|psicolog[oa]|psychologe|psychologin|th[eé]rapeute|terapeuta|therapeut\w*|m[eé]decin|m[eé]dic[oa]|arzt|[aä]rztin|"
    r"cl[ií]nica|clinique|klinik|grupo|groupe|gruppo|gruppe)\b.{0,40}\b(?:en|em|à|a|in|près de|cerca de|perto de|vicino a) (?-i:[A-ZÀ-Þ])|"
    r"(?:找|哪里|哪儿|有没有|推荐|谁能).{0,20}(?:支持|互助|小组|治疗|咨询|心理|医生|诊所|评估|诊断|机构|服务|帮|图书馆|游泳|公园)", re.I)
_OTHERS = re.compile(
    r"\b(?:success (?:patterns?|stories)|similar (?:people|users)|"
    r"what(?: else)? (?:has |have |had )?(?:worked|helped) (?:for )?(?:other|others|people|someone|anyone)|"
    r"what (?:did|do|have) (?:others|other people|other users|people like me|people with \w+) (?:try|do|find|use|tried|done|found|used)|"
    r"(?:has|did) (?:this|it|that|anything) (?:ever )?(?:work|worked|help|helped) (?:for )?(?:anyone|someone|other people|others)|"
    r"how (?:do|did|have) (?:others|other people|people like me|people with \w+) (?:cope|coped|manage|managed|handle|handled|deal|dealt|get (?:through|by)|got (?:through|by)|do (?:it|this))|"
    r"(?:how many|did|have|has) (?:other )?(?:people|users|others) (?:like me|with (?:my|the same))|"
    r"people with (?:my|your|the same) (?:mix|barriers|norms))\b|"
    # The same question in the other languages the apps are in: what worked for, or was tried by, other people.
    # Always in the past or the perfect, so “how can I help other people?” and “how do I tell others?” don't count.
    r"\b(?:funcionó|(?:les?|a) funciono|(?:ha|han) funcionado|sirvi[oó]|(?:ha|han) servido|ayudó|(?:ha|han) ayudado|(?:ha|han) probado|probaron|(?:ha|han) hecho|hicieron)\b"
    r"[^.?!]{0,40}\b(?:otr[oa]s personas|a otr[oa]s|otra gente|los dem[aá]s|(?:personas|gente) como yo)\b|"
    r"\b(?:otr[oa]s personas|otra gente|los dem[aá]s|(?:personas|gente) como yo)\b[^.?!]{0,30}\b(?:(?:ha|han) (?:probado|hecho|encontrado|usado)|probaron|hicieron)\b|"
    r"\b(?:a (?:march[eé]|fonctionn[eé]|aid[eé])|ont (?:essay[eé]|fait|trouv[eé]|utilis[eé]))\b[^.?!]{0,30}\b(?:les autres|d['’]autres|des (?:gens|personnes) comme moi)\b|"
    r"\b(?:les autres|d['’]autres(?: personnes| gens)?|des (?:gens|personnes) comme moi)\b[^.?!]{0,30}\b(?:ont (?:essay[eé]|fait|trouv[eé]|utilis[eé])|a (?:march[eé]|fonctionn[eé]|aid[eé]))\b|"
    r"\bcomment (?:font|s['’]y prennent|ont fait) les autres\b|"
    r"\bwas (?:hat|haben)\b[^.?!]{0,30}\b(?:anderen?|(?:leuten|menschen|leute) wie (?:mir|ich))\b[^.?!]{0,20}\b(?:geholfen|funktioniert|versucht|probiert|ausprobiert|gemacht|gebracht)\b|"
    r"\bwie (?:machen|schaffen|bew[aä]ltigen|haben) (?:das |es )?(?:andere|leute wie ich|menschen wie ich)\b|"
    r"\b(?:ha (?:funzionato|aiutato)|hanno (?:provato|fatto|trovato|usato))\b[^.?!]{0,30}\b(?:gli altri|(?:le )?altre persone|persone come me)\b|"
    r"\b(?:gli altri|altre persone|persone come me)\b[^.?!]{0,30}\bhanno (?:provato|fatto|trovato|usato)\b|"
    r"\bcome (?:fanno|hanno fatto|se la cavano) (?:gli altri|le altre persone)\b|"
    r"\b(?:funcionou|ajudou|deu certo)\b[^.?!]{0,30}\b(?:outras pessoas|os outros|pessoas como eu)\b|"
    r"\b(?:outras pessoas|os outros|pessoas como eu)\b[^.?!]{0,30}\b(?:tentaram|fizeram|usaram|experimentaram)\b|"
    r"\bcomo (?:os outros|outras pessoas) (?:fazem|fizeram|lidam|conseguem|conseguiram)\b|"
    r"(?:别人|其他人|(?:跟|和)我一样的人|像我这样的人)[^。？！?]{0,10}(?:怎么做|怎么办到|怎么应对|怎么处理|是怎么(?:做|办|应对|处理|熬过|坚持|开始)|试过|用过)|"
    r"(?:对|帮到(?:过)?|帮助过)(?:别人|其他人|(?:跟|和)我一样的人|像我这样的人)[^。？！?]{0,8}(?:有用|有效|有帮助|管用)|"
    r"什么(?:帮到|帮助)(?:过|了)?(?:别人|其他人)", re.I)


# An assessment for a condition is a service, not schoolwork: “I need an ADHD assessment”, “necesito una evaluación de TDAH”.
_CONDITION = (r"(?:adhd|add|audhd|tdah|adhs|asd|autis\w+|asperger\w*|dyslexi\w+|dislexi\w+|dislessi\w+|dyscalculi\w+|dyspraxi\w+|learning disabilit(?:y|ies)|neuro\w+|"
              r"psych\w+|ocd|bipolar|tourette\w*)")
_TEST = r"(?:assessments?|evaluations?|diagnosis|testing|screening|evaluaci[oó]n|diagn[oó]stico|[eé]valuation|diagnostic|bilan|valutazione|diagnosi|avalia[cç][aã]o|(?:ab)?kl[aä]rung|untersuchung|diagnos(?:e|tik))"
_TESTED = re.compile(
    rf"\b(?:needs?|wants?|would like|looking for|afford|get|necesit\w+|quiero|busco|besoin d[’'e]|cherche|voudrais|bisogno di|cerco|vorrei|precis\w+|procuro|quero|brauche\w*|suche|möchte)\s?"
    rf"(?:to (?:get|have|find|book) |de )?(?:an?|some|any|free|low|affordable|un|une|una|um|uma|eine?n?)\b[^.?!\n]{{0,40}}\b(?:{_CONDITION}\b\W{{0,3}}(?:\w+ )?{_TEST}|{_TEST}\b[^.?!,\n]{{0,20}}\b{_CONDITION})\b"
    r"(?! (?:plan|letter|report|form|paperwork|note|results?)\b)|"
    r"\b(?:needs?|wants?|would like|trying|afford) to (?:get|be) (?:assessed|tested|diagnosed|evaluated|screened)\b|"
    r"(?:需要|想要?|要)(?:做|去|找|一[个次]|[^，。？！我你]){0,8}(?:多动症|自闭症|孤独症|阅读障碍|adhd).{0,4}(?:评估|诊断|检查|测试)", re.I)
# No insurance, and a kind of help: “dentist no insurance”, “I'm uninsured and need a clinic”.
_UNINSURED = re.compile(
    r"\b(?:un(?:der)?insured|(?:no|not|without|lost|do not have|don['’]?t have)(?: (?:any|my|the|health|medical|dental|drug))* (?:insur(?:ance|ed)|coverage|ohip|medicaid|health card)|"
    r"(?:sin|sans|senza|sem|ohne) (?:seguro|plano de sa[uú]de|conv[eê]nio|assurance|assicurazione|(?:kranken)?versicherung))\b|(?:没有?|无)(?:医疗|健康)?保险", re.I)
_SERVICE = re.compile(rf"\b(?:{_WHAT}|{_TEST}|dentist[ae]s?|zahn[aä]rzt\w*|terapeut\w+|th[eé]rapeutes?|therapeut\w*|psic[oó]log\w+|m[eé]dic[oa]s?|m[eé]decins?|[aä]rzt\w*|cl[ií]nic\w+|cliniques?|klinik\w*)\b|"
                      r"治疗师|咨询师|医生|诊所|牙医|小组", re.I)
_SEEKING = re.compile(r"\b(?:needs?|wants?|looking|find|see|get|afford)\b", re.I)
# Telling, asking how, or somebody's own doctor, in the languages _ADVICE doesn't read.
_THEIRS = re.compile(r"\b(?:c[oó]mo|comment|come|wie|que|che|dass|mi|mon|ma|mein\w*|meu|minha|mio|mia|estoy|je|ich|sono|estou|tengo|tenho|ho)\b|[我你]|怎么|如何|什么|吗|告诉", re.I)

# The object of “find” is time, not the service the person plans to call.
_TIME_BLOCK = re.compile(
    r"^\W*(?:(?:please|can you|could you|would you)\s+)*(?:find|show|get|give) (?:me )?(?:a )?"
    r"(?:free |open |available )?(?:\d+|half an|an|one)[ -]+(?:free |open |available )?(?:min(?:ute)?s?|h(?:ou)?rs?)\b"
    r"(?:[ -]+(?:slot|block|window|of free time))?(?:\s+(?:today|tomorrow|to|for|on|this|in my calendar)\b|\W*$)", re.I)
# A separate question beats “what should I do first?”, not “what should I ask my therapist about who can help?”
_ASK_WHO = re.compile(r"(?:^|[.?!,;:]\s*|\band\s+)(?:and\s+)?who (?:can|could|will|would) (?:help|support|assess|diagnose)\b", re.I)


def wants_listing(text: str) -> bool:
    """Someone is asking the app to find a service, a group or a place, or for the picks saved for them."""
    if _TIME_BLOCK.search(text):
        return False
    if _SAVED.search(text) or _ELSEWHERE.search(text) or _ASK_WHO.search(text):
        return True
    if _ADVICE.search(text):
        return False
    if _ASKING.search(text) or _TESTED.search(text):
        return True
    uninsured = _UNINSURED.search(text) and _SERVICE.search(text)
    if uninsured and _SEEKING.search(text):
        return True
    return bool(_PHRASE.match(text) and (_TOPIC.search(text) or uninsured and not _THEIRS.search(text)) and not _SAYING.search(text))


def wants_others(text: str) -> bool:
    """Someone is asking what other people tried. A plan has no such results: the app answers from real stories."""
    return bool(_OTHERS.search(text))


# Ordinary words that come before “centre” or “services” in advice, or start a sentence.
_ORDINARY = frozenset(
    "the a an your their its any some local ask call email contact visit try use find check if when most many student students disability accessibility "
    "accessible health mental counselling counseling community career careers learning academic crisis emergency campus family public university college "
    "school support peer social and of for legal aid employment human wellness writing tutoring library recreation medical youth city or tell look at to "
    "from with this that these those each every one online walk-in hr".split())
_MAY_NAME = _ORDINARY | frozenset(
    "i hurtle resourcehub autinerary path saved settings focus calendar journal monday tuesday wednesday thursday friday saturday sunday january february "
    "march april may june july august september october november december adhd autism pomodoro mom mum dad dr".split())
_ORG = re.compile(r"\b((?:[A-Z][\w&’'-]*\s+(?:(?:of|for|and|the|&)\s+)?){1,5})(?:Clinic|Foundation|Association|Charity|Organi[sz]ation|Helpline|Hotline|"
                  r"Institute|Initiative|Society|Network|Alliance|Council|Coalition|Cent(?:re|er)|Hospital|Services?|Program(?:me)?|Line)\b")
_SEND_TO = re.compile(r"\b(?:[Cc]ontact|[Vv]isit|[Tt]ry|[Cc]all|[Uu]se|[Dd]ownload|[Jj]oin|[Rr]ecommend|[Ll]ook up|[Ss]earch for|[Cc]heck out|[Ss]ign up (?:for|with))\s+(?:the\s+)?([A-Z][\w’'-]*)")
# Any address, but not a file (“resume.pdf”).
_LINK = re.compile(r"https?\s*:|www\s*\.|\w@\w|\b[\w-]{2,}\.(?!(?:pdf|docx?|txt|xlsx?|pptx?|png|jpe?g|csv|zip|mp3|mp4|md|js)\b)[a-z]{2,}\b")
# The directory of crisis lines is the one address we give a model (core/crisis.py), so an answer keeps it.
_OUR_LINK = re.compile(r"(?:https?://)?(?:www\.)?findahelpline\.com\b/?", re.I)
_PHONE = re.compile(r"(?:\d[ ().+-]{0,2}){7}")
_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_PRICE = re.compile(r"\b(?:costs?|charges?|fees?|prices?|priced|sessions?|appointments?|therap\w+|covers?|coverage|grants?|benefits?|bursar\w+|rebates?|credits?|per (?:hour|visit|session))\b", re.I)
_AMOUNT = re.compile(r"[$€£₹]\s*\d")
_CLAIM = re.compile(
    r"\b(?:no saved (?:tools|resources|picks)|your (?:saved )?(?:list|picks) (?:has|have|contains?|includes?|is empty|are empty)|"
    r"(?:there (?:are|is)|you have|you['’]ve saved) \w+ (?:in your (?:saved )?list|(?:saved )?(?:picks?|listings?|matches))|"
    r"(?:i|we)?\s*(?:found|matched) (?:\d+|\w+) (?:\w+ )?(?:people|users|matches|listings|services)|"
    r"similar (?:people|users)|success patterns?|(?:people|others) like you|worked for (?:others|other people|similar))\b", re.I)
# The end of a sentence, but not “Dr. Lee” or “e.g. Monday”.
NOT_AN_END = "".join(rf"(?<!\b{w}\.)" for w in ("Dr", "Mr", "Mrs", "Ms", "Prof", "St", "vs", r"e\.g", r"i\.e"))
_SENTENCE = re.compile(rf"(?<=[.!?]){NOT_AN_END}(?=\s+[\"“(*]*[A-ZÀ-Þ0-9])")
_NUMBERED = re.compile(r"^(\s*)\d+([.)]\s)")


def _unsupported(sentence: str, said: str) -> bool:
    sentence = _OUR_LINK.sub(" ", sentence)
    known = {w.strip("’'-").lower() for w in re.findall(r"[\w’'-]+", said)}
    named = [w for m in _ORG.finditer(sentence) for w in m.group(1).split() if w.strip("’'").lower() not in _ORDINARY | known]
    sent = [m.group(1) for m in _SEND_TO.finditer(sentence) if m.group(1).strip("’'").lower() not in _MAY_NAME | known]
    # Someone who brought up an amount is being helped with the sums.
    price = _PRICE.search(sentence) and _AMOUNT.search(sentence) and not _AMOUNT.search(said)
    return bool(named or sent or price or _LINK.search(sentence) or _PHONE.search(_DATE.sub(" ", sentence)) or _CLAIM.search(sentence))


def without_unsupported(reply: str, said: str = "") -> str:
    """The reply without the sentences it has no source for, or "" when too little is left. `said` is what the person
    wrote: a name they used is theirs, and so are sums with their own amounts."""
    lines: list[str] = []
    number, cut = 0, False
    for line in reply.split("\n"):
        kept = [s for s in _SENTENCE.split(line) if not _unsupported(s, said)]
        text = "".join(kept).rstrip() if kept else ""
        if text != line.rstrip():
            cut = True
            if not re.search(r"\w{2}", _NUMBERED.sub("", text)):
                continue
        # A list that lost a step is numbered again.
        if _NUMBERED.match(text):
            number = 1 if re.match(r"\s*1[.)]\s", text) else number + 1
            text = _NUMBERED.sub(rf"\g<1>{number}\2", text)
        lines.append(text)
    if not cut:
        return reply
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()
    return text if len(re.findall(r"\w+", text)) >= 8 else ""
