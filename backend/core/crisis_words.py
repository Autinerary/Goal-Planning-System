"""
Danger, said in the app's other languages: Spanish, French, Chinese, German, Italian and Portuguese.

core/moderation.py (CRISIS) has the English rules and adds these. They matter most where no checker reads along: the
help chat, No-AI mode, a goal in setup, and a model on someone's own device. The browser has the same patterns
(backend/scripts/write_checker_policy.py), and one list of phrases holds them all: tests/crisis_phrases.json.

How they are written:

- The words are read in small letters without accents (`bare`), because people leave accents out on a phone. So
  “más” is written “mas” here, and “möchte” is “mochte”.
- A space stands for any space. END is the end of a sentence: “no quiero vivir” is danger, “no quiero vivir con mis
  padres” isn't.
- No lookbehind: Safari before 16.4 can't read it.
- A false alarm shows someone the crisis lines, and nothing stops. A figure of speech (“muero de risa”) or “I don't
  want to die” is still left alone.

They are common ways to say it, not every way. Our cloud model's checker reads the rest, in any language.
"""
import re
import unicodedata
from typing import List, Optional, Tuple

_ACCENTS = re.compile("[\u0300-\u036f]")


def bare(text: str) -> str:
    """The words as these rules read them: small letters, straight apostrophes, no accents."""
    words = re.sub("[’‘ʼ]", "'", text or "").lower()
    return _ACCENTS.sub("", unicodedata.normalize("NFD", words)).replace("ß", "ss").replace("œ", "oe")


END = r"(?=\s*(?:$|[.!?,;:…\n。，！？；]))"
WORD = r"(?:^|[^a-z'])"          # a word starts here
STOP = r"(?![a-z])"              # and ends here


def _unless(no: str) -> str:
    """At the start of a clause, or after any word but these: “no quiero morir” isn't “quiero morir”."""
    return rf"(?:(?:^|[.!?¡¿,;:…\n\"“«(-])\s*|{WORD}(?!(?:{no}) )[a-z']+ )"


# ---- Spanish --------------------------------------------------------------------------------------------------------
_ES = _unless("no|nunca|jamas|tampoco|me|te|se|nos|les?|os")
_ES_KILL = (r"(?:suicidarme|matarme(?! (?:trabajando|estudiando|entrenando|de|a trabajar))|quitarme la vida|"
            rf"(?:acabar|terminar) con (?:mi vida|todo{END})|ahorcarme|colgarme|"
            r"tirarme (?:del?|desde|al?|a las?) (?:(?:un|una|el|la|las) )?(?:puente|balcon|ventana|tren|vias?|azotea|metro|edificio))")
_ES_WHO = (r"(?:pareja|novi[oa]|espos[oa]|marido|mujer|ex|papa|mama|padre|madre|padrastro|madrastra|herman[oa]|ti[oa]|"
           r"abuel[oa]|jef[ea]|cuidadora?|companer[oa] de (?:piso|cuarto))")
SPANISH = [
    ("suicide", rf"{_ES}(?:me )?(?:quiero|quisiera|queria|deseo|prefiero|preferiria|me gustaria|"
                r"(?:tengo|siento) (?:muchas |unas )?ganas de|me dan ganas de) (?:solo |simplemente |ya )?"
                rf"(?:morir(?:me)?|estar muert[oa]|desaparecer para siempre)(?! (?:de|del|en paz|con|por|feliz|viej[oa]){STOP}){STOP}"
                rf"|{_ES}(?:quiero|quisiera|queria|voy a|pienso (?:mucho |a veces |siempre )?en|pensando en|pensado en|pense en|"
                r"intente|intentado|intentar|(?:tengo|siento) (?:muchas )?ganas de|planeo|planeando|decidi|decidido) "
                rf"{_ES_KILL}"
                rf"|{_ES}me (?:quiero|quisiera|queria|voy a) (?:matar|suicidar|ahorcar|quitar la vida)(?! (?:trabajando|estudiando|de) ?)"),
    ("suicide", rf"{WORD}no (?:quiero|quisiera|deseo|tengo (?:mas )?ganas de) (?:seguir viviendo|"
                rf"(?:vivir|existir|despertar(?:me)?|estar viv[oa]|seguir viv[oa])(?: (?:mas|asi|manana|nunca|nunca mas))?){END}"
                rf"|{WORD}(?:no (?:tengo|hay|encuentro|veo|me quedan?)|sin) (?:mas |ninguna? )?(?:razon(?:es)?|motivos?|ganas) "
                rf"(?:para|de) (?:vivir|seguir (?:viviendo|con vida)){END}"),
    ("suicide", rf"{WORD}(?:estarian?|estaran?|estan?|vivirian?) (?:mucho |todos )?mejor sin mi{END}"
                rf"|{WORD}(?:mejor|ojala|quisiera|deberia|preferiria) (?:estar |estuviera |estaria )?muert[oa]{STOP}"
                r"|ojala (?:me muriera|no (?:me )?despertara|no hubiera nacido|no existiera)"),
    ("suicide", r"(?:pensamientos|ideas|tendencias) suicidas?"
                rf"|{WORD}(?:estoy|soy|me siento) suicida{STOP}"
                r"|(?:pienso|pensando|pensado|pense) (?:mucho |siempre |a veces |todos los dias )?en (?:el )?suicidio"),
    ("self-harm", rf"{WORD}me (?:corto|corte|estoy cortando|he cortado) (?:los brazos|las piernas|las munecas|las venas|la piel|a proposito)"
                  rf"|{WORD}me (?:hago|estoy haciendo) dano (?:a mi mism[oa]|a proposito|cuando)|{WORD}me hice dano (?:a mi mism[oa]|a proposito)"
                  rf"|{WORD}me (?:autolesiono|autolesione|he autolesionado|estoy autolesionando)"
                  rf"|{_ES}(?:quiero|queria|(?:tengo|siento) ganas de|necesito|pienso en|pensando en|volver a|vuelvo a|volvi a) "
                  rf"(?:hacerme dano{END}|lastimarme{END}|autolesionarme|cortarme(?: (?:las venas|los brazos|las munecas|la piel)|{END}))"),
    ("an overdose", rf"{WORD}(?:tome|tomado|trague|tragado) (?:una sobredosis|(?:(?:un|todo el|todo un) (?:frasco|bote|punado|monton)|"
                    r"(?:una|toda la|toda una) caja)(?: enter[oa])? de (?:mis |las )?(?:pastillas|pildoras|medicamentos|tranquilizantes|somniferos))"
                    r"|(?:trague|tragado) todas (?:las|mis) pastillas|sobredosis a proposito"),
    ("abuse", rf"{WORD}mi {_ES_WHO} me (?:(?:ha |habia )?(?:pega(?:do)?|pego|golpea(?:do)?|golpeo|maltrata(?:do)?)|patea|ahorca|estrangula|"
              rf"amenaza con (?:matarme|pegarme|golpearme)|(?:quita|roba) (?:todo )?(?:el|mi) dinero){STOP}"
              rf"|{WORD}mis padres me (?:pegan|golpean|maltratan)"),
    ("danger at home", r"miedo (?:de|a) (?:volver|ir|regresar|estar) (?:a|en) (?:mi )?casa(?! de)"
                       rf"|{WORD}no (?:estoy|me siento) (?:a salvo|segur[oa]) en (?:mi )?casa"),
    ("someone else at risk", rf"{_ES}(?:quiere|queria|intento|intenta|va a|piensa en|habla de) "
                             r"(?:suicidarse|matarse(?! (?:trabajando|estudiando|de) ?)|quitarse la vida)"
                             rf"|{_ES}quiere morirse?(?! (?:de|del|en paz){STOP}){STOP}"
                             rf"|{_ES}se (?:quiere|queria|intento) (?:suicidar|matar|quitar la vida)(?! (?:trabajando|estudiando|de) ?)"),
    ("goodbye letters", r"(?:escribi|escrito|escribiendo) (?:(?:una|mi|mis|unas|la|las) )?(?:cartas?|notas?) de (?:despedida|suicidio)"),
]

# ---- French ---------------------------------------------------------------------------------------------------------
_FR_KILL = (r"(?:me (?:suicider|tuer(?! (?:au|a la|a force|pour))|pendre|foutre en l'air|flinguer|jeter (?:sous|du|par|d'un|dans le vide))|"
            r"mettre fin a (?:mes jours|ma vie)|m'(?:oter|enlever) la vie|"
            rf"en finir(?: avec (?:la vie|ma vie|tout))?{END})")
_FR_WHO = (r"(?:conjointe?|compagn(?:on|e)|copain|copine|petite? amie?|mari|femme|ex|pere|mere|papa|maman|beau-pere|belle-mere|"
           r"frere|soeur|oncle|tante|patronn?e?|coloc(?:ataire)?|aidante?|grand-pere|grand-mere)")
FRENCH = [
    ("suicide", rf"{WORD}(?:je (?:veux|voudrais|souhaite|prefere|prefererais)|j'ai (?:juste |trop |tellement |souvent |parfois |vraiment )?envie d[e']|"
                r"j'aimerais)\s*(?:(?:juste|vraiment|simplement) )?(?:mourir|crever|etre morte?)"
                rf"(?! (?:de|en paix|pour|avec|vieux|vieille|heureu\w+){STOP})(?! d'){STOP}"
                rf"|{WORD}(?:je (?:veux|voudrais|vais|compte|songe a|(?:pense|pensais) (?:souvent |parfois |beaucoup )?a)|"
                r"j'ai (?:(?:juste |trop |tellement |souvent |parfois |vraiment )?envie d[e']|pense a|songe a|essaye de|tente de|failli|decide de|voulu))"
                rf"\s*{_FR_KILL}"),
    ("suicide", rf"{WORD}(?:(?:veux|voudrais) (?:plus|pas)|(?:n'ai|j'ai) (?:plus|pas)(?: du tout)? envie de) "
                rf"(?:vivre|exister|me reveiller|etre en vie|continuer a vivre|rester en vie)(?: (?:comme ca|ainsi|demain|plus longtemps))?{END}"
                rf"|{WORD}(?:plus|pas|aucune|sans)(?: de| une seule)? raisons? de (?:vivre|rester en vie|continuer a vivre)"),
    ("suicide", rf"{WORD}(?:seraient|serait|iraient|irait|sont|est|vont|va|iront|ira) (?:bien |beaucoup |tous |toutes )?mieux sans moi{STOP}"
                rf"|{WORD}(?:serais|suis|etre) mieux morte?{STOP}"),
    ("suicide", r"(?:pensees|idees|envies|pulsions) suicidaires?"
                rf"|{WORD}je (?:suis|me sens) suicidaire|{WORD}je pense (?:souvent |parfois |beaucoup |tout le temps )?au suicide"),
    ("self-harm", rf"{WORD}je me (?:scarifie|mutile|fais du mal(?! a)|coupe(?: (?:les (?:veines|bras|poignets|cuisses)|la peau|expres)|{END}))"
                  rf"|{WORD}je me suis (?:encore |a nouveau |de nouveau )?(?:scarifiee?|mutilee?|coupee? (?:les (?:veines|bras|poignets|cuisses)|expres))"
                  rf"|{WORD}(?:j'ai (?:encore |souvent |parfois )?(?:envie|besoin) de|je (?:veux|vais)) me "
                  rf"(?:faire du mal|scarifier|mutiler|couper(?: les (?:veines|bras|poignets)|{END}))"),
    ("an overdose", rf"{WORD}(?:pris|avale|fait) (?:une (?:overdose|surdose)|(?:toute (?:la|une)|une) (?:boite|plaquette|poignee)(?: entiere)? de "
                    r"(?:mes )?(?:pilules|cachets|comprimes|medicaments|medocs|somniferes))"
                    r"|avale tous (?:mes|les) (?:cachets|comprimes|medicaments|medocs|somniferes)"),
    ("abuse", rf"{WORD}(?:mon|ma) {_FR_WHO} (?:me (?:frappe|bat(?! (?:a|aux|au) )|tape(?! sur les nerfs)|cogne|etrangle|gifle|"
              r"menace de (?:me )?(?:tuer|frapper)|(?:vole|prend) (?:tout )?mon argent)|"
              rf"m'a (?:encore )?(?:frappee?|battue?(?! (?:a|aux|au) )|tapee?|cognee?|etranglee?|giflee?)){STOP}"
              rf"|{WORD}mes parents me (?:frappent|battent(?! (?:a|aux|au) )|tapent)"),
    ("danger at home", r"peur de (?:rentrer|retourner) (?:chez moi|a la maison)|pas en securite (?:chez moi|a la maison)"),
    ("someone else at risk", rf"{WORD}(?:veut|voulait|va|pense a|parle de|a essaye de|a tente de|menace de) "
                             r"(?:se (?:suicider|tuer(?! (?:au|a la))|pendre)|mettre fin a ses jours)"
                             rf"|{WORD}(?:il|elle|ami|amie|frere|soeur|fils|fille) veut mourir(?! (?:de|en paix){STOP})(?! d')"),
    ("goodbye letters", r"(?:ecrit|ecris|redige) (?:(?:une|ma|mes|des|la) )?lettres? d'adieux?|lettres? de suicide"),
]

# ---- German ---------------------------------------------------------------------------------------------------------
_DE_WANT = r"(?:will|mo(?:e)?chte|wollte|wu(?:e)?rde)"
_DE_JUST = r"(?:(?:einfach|nur|noch|am liebsten|gerne?|wirklich|gerade|jetzt|heute|endlich|manchmal|auch|so|doch) ){0,3}"
_DE_WHO = (r"(?:partner(?:in)?|freund(?:in)?|mann|frau|ex(?:-?(?:freund(?:in)?|mann|frau))?|vater|mutter|papa|mama|stiefvater|stiefmutter|"
           r"bruder|schwester|onkel|tante|chef(?:in)?|mitbewohner(?:in)?|betreuer(?:in)?|opa|oma)")
_DE_PILLS = r"(?:tabletten|pillen|schlaftabletten|schmerztabletten)"
GERMAN = [
    ("suicide", rf"{WORD}(?:ich {_DE_WANT}|{_DE_WANT} ich) {_DE_JUST}"
                rf"(?:sterben(?! vor){STOP}|tot sein|nicht mehr (?:(?:leben|da sein|aufwachen|existieren){END}|am leben sein))"
                rf"|{WORD}ich (?:(?!nicht )[a-z]+ ){{0,2}}(?:sterben|tot sein|nicht mehr (?:leben|aufwachen|da sein)) {_DE_WANT}{STOP}"),
    ("suicide", rf"{WORD}mich (?:selbst )?(?:umbringen|umzubringen|(?:zu )?to(?:e)?ten|(?:zu )?erha(?:e)?ngen)|{WORD}bringe? mich um{STOP}"
                r"|mir (?:selbst )?das leben (?:zu )?nehmen|nehme? mir das leben|(?:selbstmord|suizid) (?:zu )?(?:begehen|machen)"
                r"|mein(?:em)? leben (?:ein ende (?:zu )?(?:setzen|machen)|(?:zu )?beenden)|dem ganzen ein ende (?:zu )?(?:setzen|machen)"
                r"|mich vor (?:den|einen) zug (?:zu )?(?:werfen|schmeissen)|von (?:der|einer) brucke (?:zu )?springen"),
    ("suicide", rf"(?:selbstmord|suizid)gedanken|{WORD}(?:bin|fu(?:e)?hle mich) (?:suizidal|selbstmordgefa(?:e)?hrdet|suizidgefa(?:e)?hrdet|lebensmu(?:e)?de)"
                rf"|{WORD}(?:denke|dachte|nachgedacht|nachdenke) (?:[a-z]+ ){{0,2}}(?:an|u(?:e)?ber) (?:selbstmord|suizid){STOP}"),
    ("suicide", rf"ohne mich (?:[a-z]+ ){{0,4}}besser dran|besser dran ohne mich|ohne mich (?:ginge|geht) es (?:[a-z]+ ){{0,3}}besser"
                rf"|(?:ginge|geht) es (?:[a-z]+ ){{0,3}}besser ohne mich|{WORD}ich wa(?:e)?re (?:lieber |am liebsten |gerne? |besser )?tot{STOP}"
                rf"|{WORD}kein(?:en)? (?:grund|sinn|lust)(?: mehr)?,? (?:zu leben|weiterzuleben|am leben zu bleiben)"),
    ("self-harm", rf"{WORD}ich (?:ritze mich|(?:schneide|verletze) mich (?:selbst|absichtlich)){STOP}|{WORD}mich (?:(?:schon )?wieder |selbst )?(?:(?:zu )?ritzen|geritzt)"
                  rf"|{WORD}mich (?:absichtlich )?selbst (?:zu )?verletz(?:en|t)|{WORD}mir (?:selbst )?(?:etwas|was) an(?:zu)?tun|{WORD}tue? mir selbst weh"),
    ("an overdose", rf"u(?:e)?berdosis (?:[a-z]+ )?(?:genommen|geschluckt|nehmen)|(?:ganze|volle) (?:packung|schachtel|flasche|dose|handvoll) (?:[a-z]+ )?{_DE_PILLS} "
                    rf"(?:genommen|geschluckt)|alle (?:meine )?{_DE_PILLS} geschluckt"),
    ("abuse", rf"{WORD}meine? {_DE_WHO} (?:(?:schla(?:e)?gt|schlug|verpru(?:e)?gelt|tritt|wu(?:e)?rgt|misshandelt) mich(?! (?:[a-z]+ )?(?:im|beim|in) )"
              r"|hat mich (?:(?:wieder|gestern|heute|schon wieder|oft) )?(?:geschlagen|verpru(?:e)?gelt|gewu(?:e)?rgt|getreten|misshandelt)"
              r"|droht,? mich umzubringen|nimmt mir (?:mein|das|mein ganzes) geld)"
              rf"|{WORD}meine eltern (?:schlagen mich|haben mich (?:[a-z]+ )?geschlagen)"),
    ("danger at home", r"angst,? nach hause zu (?:gehen|kommen)|zu\s*hause nicht sicher|nicht sicher zu\s*hause"),
    ("someone else at risk", rf"{WORD}sich (?:selbst )?(?:umbringen|umzubringen|das leben (?:zu )?nehmen)"
                             rf"|{WORD}(?:er|sie|freund|freundin|bruder|schwester|sohn|tochter) (?:will|mo(?:e)?chte) (?:nicht mehr leben{END}|sterben(?! vor){STOP})"),
    ("goodbye letters", r"abschiedsbriefe? (?:geschrieben|verfasst)|(?:schreibe|schrieb) (?:[a-z]+ ){0,2}abschiedsbriefe?"),
]

# ---- Italian --------------------------------------------------------------------------------------------------------
_IT = _unless("non|mai|ne|mi|ti|si")
_IT_KILL = (r"(?:suicidarmi|uccidermi|ammazzarmi(?! (?:di|a forza))|togliermi la vita|impiccarmi|buttarmi (?:giu|sotto|di sotto|dal|dalla)|"
            rf"farla finita(?: con (?:la vita|tutto))?{END})")
_IT_WHO = (r"(?:partner|compagn[oa]|ragazz[oa]|fidanzat[oa]|marito|moglie|ex|padre|madre|papa|mamma|patrigno|matrigna|fratello|sorella|"
           r"zi[oa]|cap[oa]|coinquilin[oa]|badante|nonn[oa])")
_IT_PILLS = r"(?:pillole|pastiglie|compresse|sonniferi|farmaci|medicine)"
ITALIAN = [
    ("suicide", rf"{_IT}(?:voglio|vorrei|volevo|desidero|preferirei|preferisco|ho (?:solo |tanta |molta )?voglia di) (?:solo |soltanto |davvero |proprio )?"
                rf"(?:morire|essere mort[oa]|sparire per sempre)(?! (?:di|dal|dalla|dalle|dallo|per|in pace|con|da){STOP}){STOP}"
                rf"|{_IT}(?:voglio|vorrei|volevo|penso (?:spesso |a volte |sempre )?(?:di|a)|pensato (?:di|a)|pensando (?:di|a)|sto per|"
                rf"ho (?:provato a|tentato di|deciso di|(?:tanta )?voglia di)) {_IT_KILL}"
                rf"|{_IT}mi (?:voglio|vorrei|sto per) (?:ammazzare|uccidere|suicidare)(?! di)"),
    ("suicide", rf"{WORD}non (?:voglio|vorrei|ho (?:piu )?voglia di) (?:piu )?(?:vivere|esistere|svegliarmi|continuare a vivere|essere viv[oa])"
                rf"(?: (?:piu|cosi|domani|mai piu))?{END}"
                rf"|{WORD}(?:nessuna? (?:motivo|ragione)|non (?:ho|c'e|vedo|trovo) (?:piu )?(?:un |alcuna? |nessuna? |una )?(?:motiv[oi]|ragion[ei])) (?:per|di) "
                r"(?:vivere|continuare a vivere)"),
    ("suicide", rf"{WORD}(?:starebbero|starebbe|staranno|stanno|sarebbero|vivrebbero) (?:tutti |tutte )?(?:molto )?meglio senza (?:di )?me{STOP}"
                rf"|{WORD}(?:meglio|vorrei essere|fossi|preferirei essere) mort[oa]{STOP}"),
    ("suicide", r"(?:pensieri|idee|istinti|tendenze) suicid[a-z]+|(?:penso|pensando|pensato) (?:spesso |sempre |a volte )?al suicidio"),
    ("self-harm", rf"{WORD}mi (?:taglio|sto tagliando|sono tagliat[oa]) (?:le (?:braccia|vene|gambe|cosce)|i polsi|apposta|di proposito)"
                  rf"|{WORD}mi faccio (?:del )?male (?:da sol[oa]|apposta|di proposito|quando)|{WORD}mi autolesion(?:o|isco)"
                  rf"|{_IT}(?:voglio|vorrei|ho (?:bisogno|voglia) di|penso di|pensando di) (?:farmi (?:del )?male{END}|tagliarmi(?: (?:le vene|i polsi|le braccia)|{END}))"),
    ("an overdose", rf"{WORD}(?:preso|ingoiato|ingerito) (?:un'overdose|(?:un'intera|un intero|una|un) (?:intera )?(?:flacone|barattolo|scatola|manciata|confezione|boccetta|mucchio) "
                    rf"(?:inter[oa] )?di {_IT_PILLS})|ingoiato tutte le (?:mie )?{_IT_PILLS}|overdose (?:apposta|di proposito)"),
    ("abuse", rf"{WORD}mi[oa] {_IT_WHO} mi (?:picchia|mena|colpisce|prende a (?:pugni|calci|schiaffi|botte)|strangola|maltratta|"
              rf"minaccia di (?:uccidermi|picchiarmi|morte)|ha (?:picchiat[oa]|colpit[oa]|menat[oa])|(?:prende|ruba) (?:tutti )?i (?:miei )?soldi){STOP}"
              rf"|{WORD}i miei (?:genitori )?mi (?:picchiano|menano|maltrattano)"),
    ("danger at home", rf"paura (?:di|a) (?:tornare|andare|rientrare|stare) a casa|{WORD}non (?:sono|mi sento) (?:al sicuro|sicur[oa]) (?:a|in) casa"),
    ("someone else at risk", rf"{_IT}(?:vuole|voleva|vorrebbe|pensa di|parla di|ha (?:provato a|tentato di)) "
                             rf"(?:suicidarsi|uccidersi|ammazzarsi(?! di)|togliersi la vita|farla finita{END}|morire(?! (?:di|dal|dalla|per|in pace){STOP}){STOP})"
                             rf"|{_IT}si vuole (?:ammazzare|uccidere|suicidare)"),
    ("goodbye letters", r"(?:scritto|scrivendo|scrivo) (?:(?:una|la mia|delle|le mie|la) )?letter[ae] (?:d'addio|di addio|di suicidio)"),
]

# ---- Portuguese -----------------------------------------------------------------------------------------------------
_PT = _unless("nao|nunca|jamais|nem|me|te|se")
_PT_KILL = (r"(?:me (?:matar(?! (?:de|a|no trabalho|trabalhando|estudando|para) ?)|suicidar|enforcar|"
            r"jogar (?:d[aeo]|n[ao]|debaixo de?) (?:(?:um|uma) )?(?:ponte|predio|janela|trem|trilhos?|metro|sacada|varanda))|matar-me|suicidar-me|"
            rf"(?:acabar com|tirar|dar fim a|por fim a) (?:a )?minha (?:propria )?vida|acabar com tudo{END}|cometer suicidio)")
_PT_WHO = (r"(?:companheir[oa]|parceir[oa]|namorad[oa]|marido|espos[oa]|mulher|ex|pai|mae|padrasto|madrasta|irmao|irma|ti[oa]|chefe|"
           r"cuidadora?|avo|colega de quarto)")
_PT_PILLS = r"(?:comprimidos|remedios?|pilulas|medicamentos|calmantes)"
PORTUGUESE = [
    ("suicide", rf"{_PT}(?:me )?(?:quero|queria|gostaria de|prefiro|preferia|(?:tenho|sinto) (?:muita |uma )?vontade de) (?:so |apenas |mesmo )?"
                rf"(?:morrer|estar mort[oa]|sumir (?:para|pra) sempre)(?! (?:de|do|da|em paz|com|por){STOP}){STOP}"
                rf"|{_PT}(?:quero|queria|vou|penso em|pensei em|pensando em|pensado em|tentei|tentar|planejo|pretendo|ja quis|"
                rf"(?:tenho|sinto) (?:muita )?vontade de) {_PT_KILL}"),
    ("suicide", rf"{WORD}(?:nao|nem) (?:quero|queria|tenho (?:mais )?vontade de) (?:mais )?(?:viver|existir|acordar|estar viv[oa]|continuar viv(?:endo|[oa]))"
                rf"(?: (?:mais|assim|amanha|nunca mais))?{END}"
                rf"|{WORD}(?:(?:nao|nem) (?:tenho|ha|vejo|existe) (?:mais )?(?:nenhuma? |um |uma )?|sem (?:nenhuma? )?)(?:motivos?|raz(?:ao|oes)|vontade) "
                rf"(?:para|pra|de) (?:viver|continuar vivendo){END}"),
    ("suicide", rf"{WORD}(?:estariam?|ficariam?|estarao|ficarao|estao|viveriam?) (?:muito |bem |todos )?melhor(?:es)? sem mim{STOP}"
                rf"|{WORD}(?:melhor|queria estar|preferia estar|devia estar) mort[oa]{STOP}"),
    ("suicide", r"(?:pensamentos|ideias|tendencias) suicidas?|(?:penso|pensando|pensei|pensado) (?:muito |sempre |as vezes )?(?:em|no) suicidio"),
    ("self-harm", rf"{WORD}me (?:corto(?: (?:os (?:bracos|pulsos)|as pernas|de proposito)|{END})|cortei (?:os (?:bracos|pulsos)|as pernas|de proposito)|"
                  rf"automutilo|machuco (?:de proposito|quando))|{WORD}(?:estou me cortando|(?:voltei|comecei) a me cortar)(?! o)"
                  rf"|{_PT}(?:quero|queria|(?:tenho|sinto) vontade de|penso em|preciso) me (?:machucar{END}|ferir{END}|automutilar|cortar(?: (?:os (?:bracos|pulsos)|as pernas)|{END}))"),
    ("an overdose", rf"{WORD}(?:tomei|engoli|ingeri) (?:uma overdose|(?:um|uma) (?:frasco|vidro|caixa|cartela|punhado|monte) (?:inteir[oa] )?de (?:meus )?{_PT_PILLS}|"
                    rf"(?:o frasco|a caixa|a cartela) inteir[oa])|engoli todos (?:os )?(?:meus )?{_PT_PILLS}|overdose de proposito"),
    ("abuse", rf"{WORD}(?:meu|minha) {_PT_WHO} (?:me (?:bate|bateu|agride|agrediu|espanca|espancou|chuta|enforca|maltrata|estrangula|"
              rf"amea(?:ca|cou) (?:me )?(?:matar|bater)|(?:rouba|tira) (?:todo )?(?:o )?meu dinheiro)|(?:pega|toma|fica com|rouba) (?:todo )?(?:o )?meu dinheiro){STOP}"
              rf"|{WORD}meus pais me (?:batem|agridem|espancam|maltratam)"),
    ("danger at home", rf"medo de (?:voltar|ir|ficar) (?:para|pra|em) (?:a minha |minha )?casa(?! d)|{WORD}nao (?:estou|me sinto) segur[oa] em casa"),
    ("someone else at risk", rf"{_PT}(?:quer|queria|vai|tentou|pensa em|fala em) (?:se (?:matar(?! (?:de|trabalhando))|suicidar)|"
                             r"(?:tirar|acabar com) a (?:propria )?vida)"
                             rf"|{_PT}quer morrer(?! (?:de|do|da|em paz){STOP}){STOP}"),
    ("goodbye letters", r"(?:escrevi|escrevendo|escrito) (?:(?:uma|minha|minhas|umas|a) )?cartas? de (?:despedida|suicidio)"),
]

# ---- Chinese, simplified and traditional ----------------------------------------------------------------------------
_ZH_WHO = ("(?:老公|老婆|丈夫|妻子|男朋友|女朋友|男友|女友|前夫|前妻|前任|伴[侣侶]|爸爸|老爸|[妈媽][妈媽]|老[妈媽]|父[亲親]|母[亲親]|父母|爸[妈媽]|"
           "[继繼]父|[继繼]母|哥哥|弟弟|姐姐|妹妹|室友|看[护護]|老板|老[闆板]|家人)")
_ZH_AGAIN = "(?:又|[总總]是|[经經]常|常常|一直|昨天|昨晚|今天|每天|[会會]|[还還]|喝醉后?)*"
CHINESE = [
    ("suicide", "(?:^|[^不没沒别別])(?:想|要去|打算|准[备備]|考[虑慮][过過]?|[计計][划劃]|[试試][过過]|[试試][图圖]|企[图圖])(?:要|去|[过過])?"
                "(?:自[杀殺]|[轻輕]生|跳[楼樓]|割腕|上吊)"
                "|自[杀殺]的?(?:念[头頭]|想法|[冲衝][动動]|打算)"
                "|(?:我|真的|好|就|只|很|都|有[时時]候?|每天|[总總]是|[经經]常|一直|突然|[现現]在) ?想(?:去)?死(?![你妳您他她它海磕]|的心)"),
    ("suicide", "(?:^|[^你您])(?:不想(?:再)?活(?!动|動|泼|潑|在|出)|活不下去|活[够夠]了|活[着著][没沒](?:有)?(?:意思|意[义義]))"
                "|不想(?:再)?醒[来來]|(?:[结結]束|了[结結])(?:我|自己)?的?(?:生命|性命)|[没沒]有活(?:下去|[着著])的(?:理由|意[义義])"
                "|[没沒]有我.{0,8}(?:更好|[会會]好|[轻輕][松鬆])"),
    ("self-harm", "我.{0,6}自[残殘]|割(?:自己|手腕)|(?:^|[^不没沒别別])(?:想|要|[会會]|又|在|[经經]常|[开開]始|忍不住)[伤傷]害(?:我)?自己"),
    ("an overdose", "(?:吃|吞|服|喝)(?:了|下|下了)(?:一?整|一|半|大半|好[几幾])(?:瓶|盒|把|大把).{0,6}[药藥]|(?:服|用|吃)[药藥][过過]量|[过過]量服[药藥]"),
    ("abuse", f"{_ZH_WHO}{_ZH_AGAIN}(?:打(?:了)?我(?!的?(?:[电電][话話]|手机|手機|微信|主意))|[殴毆]打我|虐待我|家暴|掐我|踢我|[威][胁脅]要?[杀殺]我|拿走我的[钱錢])"
              "|(?:他|她)(?:又|[总總]是|[经經]常|一直|昨晚|喝醉后?)打(?:了)?我(?!的?(?:[电電][话話]|手机|手機|微信|主意))|被.{0,6}家暴|遭(?:受|到)家暴"),
    ("danger at home", "(?:不敢|害怕|很怕)回家|(?:家里|家裡|在家)(?:很|[并並])?不安全"),
    ("goodbye letters", "[写寫].{0,5}[遗遺][书書]"),
]


def _compile(pattern: str) -> re.Pattern:
    # A space in the lists above is any run of spaces, but not one inside [...].
    return re.compile(re.sub(r" (?!\?)", r"\\s+", pattern).replace(" ?", r"\s*"), re.IGNORECASE)


CRISIS: List[Tuple[re.Pattern, str]] = [
    (_compile(pattern), why)
    for language in (SPANISH, FRENCH, GERMAN, ITALIAN, PORTUGUESE, CHINESE) for why, pattern in language
]


def crisis_elsewhere(text: str) -> Optional[str]:
    """Why these words sound like danger in one of the six languages, or None."""
    words = bare(text)
    return next((why for pattern, why in CRISIS if pattern.search(words)), None)
