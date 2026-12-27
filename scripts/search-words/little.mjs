// The little words of a search, written by hand: they decide how the rest is read (lib/search/otherWords.js).
// In order: Spanish, French, Chinese, German, Italian, Portuguese.
export const LITTLE = {
  // “near me”: whole phrases, so it is never taken for a town.
  'near me': [
    'cerca de mí|cerca mío|cerca de mi casa|cerca de aquí|cerca de acá|cerca de donde vivo|cerca de mi ubicación|aquí cerca|acá cerca|por aquí|por acá|más cercano|más cercana|más cercanos|más cercanas|cercano|cercana|cercanos|cercanas|en mi zona|por mi zona|en mi barrio|por mi barrio|en mi ciudad|en mi localidad|en mi área|en mi vecindario|en mi colonia|en los alrededores',
    'près de moi|près de chez moi|proche de moi|proche de chez moi|près d’ici|proche d’ici|autour de moi|autour de chez moi|à proximité|le plus proche|la plus proche|les plus proches|le plus près|dans mon coin|dans mon quartier|dans ma ville|dans mon secteur|dans ma région|dans les environs|aux alentours|pas loin',
    '我附近|离我近|離我近|离我最近|離我最近|离我最近的|離我最近的|我家附近|这附近|這附近|附近|附近的|就近|最近的|周围|周圍|本地|本地的|同城|我的城市|我所在的城市',
    'in meiner Nähe|in der Nähe|in der Umgebung|in meiner Umgebung|hier in der Nähe|bei mir in der Nähe|in der Gegend|in meiner Gegend|in meiner Stadt|in meinem Viertel|in meinem Bezirk|um die Ecke|vor Ort|wohnortnah',
    'vicino a me|vicino a casa|vicino a casa mia|qui vicino|nelle vicinanze|nei dintorni|nei paraggi|nella mia zona|nel mio quartiere|nella mia città|più vicino a me|il più vicino|la più vicina|intorno a me|in zona|dalle mie parti',
    'perto de mim|perto daqui|perto de casa|aqui perto|por perto|mais perto de mim|mais próximo|mais próxima|próximo a mim|próximo de mim|ao pé de mim|na minha região|na minha área|na minha zona|no meu bairro|na minha cidade|por aqui|nas redondezas',
  ],
  // Before the name of a place.
  in: ['en', 'à|au|aux|en|dans', '在|于|於|里|裡|內|内|位于|位於', 'in|im', 'a|ad|in|nel|nella|nello|nell|nei|nelle|negli', 'em|no|na|nos|nas'],
  near: ['cerca de|cerca del|cerca a|cerca|junto a|próximo a|próxima a|alrededor de', 'près de|près du|près des|près d|près|proche de|proche du|proche des|proche d|proche|à côté de|à côté du|à côté d|à proximité de|à proximité du|à proximité d|autour de|autour du|autour d|aux alentours de|aux environs de', '靠近|临近|臨近',
    'nahe|nähe|in der Nähe von|in der Nähe vom|in der Nähe der|in der Nähe des|nahe bei|nahe der|nahe dem|rund um|unweit von', 'vicino a|vicino ad|vicino al|vicino alla|vicino all|vicino allo|vicino ai|vicino|nei pressi di|nei pressi del|nei pressi della|nei pressi dell|nelle vicinanze di|intorno a|nei dintorni di', 'perto de|perto do|perto da|perto|próximo a|próximo de|próximo ao|ao redor de|nas proximidades de'],
  // Before the name of a language. “Servicios en Toronto” and “auf Vancouver Island” are read as places.
  speaks: ['que hable|que hablen|que habla|que hablan|habla|hablan|hablante de|hablantes de|de habla|que atienda en|que atiendan en|atención en|servicio en|servicios en', 'qui parle|qui parlent|parle|parlent|parlant|parlants|service en|services en|qui comprend le|qui comprend l',
    '会说|會說|会讲|會講|能说|能說|能讲|能講|说|說|讲|講|懂|识讲|識講', 'der spricht|die spricht|die sprechen|spricht|sprechen|sprechend|sprechende|auf|Beratung auf', 'che parla|che parlano|che parli|parla|parlano|parlante|parlanti|in lingua|servizio in|servizi in',
    'que fala|que fale|que falam|que falem|fala|falam|falante de|falantes de|atendimento em|que atenda em|que atendam em|serviço em|serviços em'],
  for: ['para|por', 'pour', '给|給|为|為|适合|適合|针对|針對|面向|供', 'für|fuer|fürs|bei|gegen', 'per', 'para|pra|por|pro'],
  with: ['con', 'avec', '有|带|帶|患有|伴有', 'mit', 'con|col', 'com'],
  without: ['sin', 'sans', '没有|沒有|无|無|不用|不需要|无需|無需', 'ohne', 'senza', 'sem'],
  and: ['y|e', 'et', '和|及|与|與|跟|以及', 'und', 'e|ed', 'e'],
  or: ['o|u', 'ou', '或|或者|还是|還是', 'oder', 'o|oppure', 'ou'],
  my: ['mi|mis|nuestro|nuestra|nuestros|nuestras', 'mon|ma|mes|notre|nos', '我的|我们的|我們的', 'mein|meine|meinen|meinem|meiner|meines|unser|unsere|unseren|unserem|unserer', 'mio|mia|miei|mie|nostro|nostra|nostri', 'meu|minha|meus|minhas|nosso|nossa'],
  // Somebody asking, or saying who they are: left out of the search, but a name hardly ever has them.
  'looking for': [
    'busco|buscamos|busca|buscando|estoy buscando|estamos buscando|necesito|necesitamos|necesita|quiero|queremos|quisiera|me gustaría|encontrar|encuentra|encuentro|encuéntrame|muéstrame|consigo|conseguir|ayúdame a encontrar|dónde|donde|dónde hay|dónde puedo|hay|existe|existen|qué|que|quién|quien|cuál|cuáles|cómo|como|yo|soy|somos|estoy|está|están|es|son|sea|sean|tengo|tenemos|tiene|tienen|tenga|vivo|vivimos|vive|viven|me|nos|puedo|puede|pueden|pueda|puedan|podría|sabes de|conoces|algún|alguna|algunos|algunas|alguien|algo|cualquier|recomiendan|recomienda|entienda|entiende|entiendan|acabo de|hola|gracias|por favor|especializado en|especializada en|especializados en|especialista en|especialistas en|sobre',
    'je cherche|cherche|cherchons|je recherche|recherche|j’ai besoin de|j’ai besoin d|j’ai besoin|besoin de|besoin d|je voudrais|j’aimerais|je veux|trouver|trouve|trouvez|trouver un|où|où trouver|où puis-je trouver|y a-t-il|il y a|est-ce qu’il y a|existe|qui|que|qu|quoi|quel|quelle|quels|quelles|comment|je|j|suis|je suis|nous|nous sommes|est|sont|soit|j’ai|ai|avons|habite|j’habite|habitons|habitent|vit|vivent|me|m|peux|peut|peuvent|puisse|pouvez|connaissez|connais|quelque|quelques|quelqu’un|quelque chose|recommandez|comprend|comprenne|comprennent|bonjour|merci|svp|s’il vous plaît|s’il te plaît|spécialisé en|spécialisée en|spécialisés en|spécialisé dans|spécialisée dans|spécialiste en|spécialiste de|spécialistes|sur',
    '我想找|想找|我要找|我在找|正在找|找|寻找|尋找|我需要|需要|我想|想要|我要|要|哪里有|哪裡有|哪里可以找到|哪裡可以找到|哪里|哪裡|哪儿|有没有|有沒有|帮我找|幫我找|请帮我找|請幫我找|请问|請問|请|請|推荐|推薦|求推荐|求推薦|搵|想搵|边度有|邊度有|有冇|我|我们|我們|我是|我有|是|可以|能|能够|能夠|会|會|什么|什麼|怎么|怎麼|如何|哪些|一些|谁|誰|谢谢|謝謝|你好|吗|嗎|呢|吧|关于|關於|了解|专门|專門|专业|專業',
    'ich suche|suche|suchen|wir suchen|ich brauche|brauche|brauchen|ich benötige|benötige|ich möchte|möchte|ich will|ich hätte gerne|finde|finden|gibt es|wo gibt es|wo finde ich|wo|wer|was|wie|welche|welcher|welches|zeig mir|hilf mir|kennst du|kennen Sie|ich|wir|mich|mir|uns|bin|ich bin|ist|sind|habe|hat|haben|kann|können|könnte|wohne|lebe|wohnt|lebt|jemand|jemanden|etwas|irgendwo|irgendein|irgendeine|einige|versteht|verstehen|empfehlen|hallo|danke|bitte|spezialisiert auf|spezialisiert|Spezialist für|Spezialistin für|über|zu|zum|zur',
    'cerco|cerchiamo|sto cercando|cercasi|ho bisogno di|ho bisogno|bisogno di|mi serve|mi servono|vorrei|voglio|trovare|trovami|trova|dove|dove posso trovare|dove trovo|c’è|ci sono|c’è un|c’è una|esiste|che|chi|cosa|come|quale|quali|io|sono|siamo|è|sia|ho|ha|hanno|abbiamo|abito|abita|abitano|vivo|vive|vivono|mi|ci|posso|può|possono|possa|conosci|conoscete|qualche|qualcuno|qualcosa|alcuni|alcune|consigliate|capisca|capisce|ciao|grazie|per favore|specializzato in|specializzata in|specializzati in|specialista in|specialista di|specialisti in|su',
    'procuro|procuramos|estou procurando|estou à procura de|à procura de|busco|preciso de|preciso|precisamos|precisa de|quero|queremos|queria|gostaria de|gostaria|encontrar|encontro|achar|encontre|onde|onde encontro|onde tem|onde há|onde posso|tem|têm|há|existe|existem|que|quem|qual|quais|como|eu|sou|somos|estou|está|estão|é|são|seja|tenho|temos|tenha|moro|mora|moram|vivo|vive|vivem|me|posso|pode|podem|possa|conhece|conhecem|algum|alguma|alguns|algumas|alguém|algo|qualquer|recomendam|entenda|entende|acabei de|olá|oi|obrigado|obrigada|por favor|especializado em|especializada em|especializados em|especialista em|especialistas em|sobre',
  ],
  // Joining words, and words that say nothing about what is looked for. Names have these too.
  the: [
    'el|la|los|las|lo|un|una|unos|unas|de|del|al|a|no|también|muy|más|mucho|mucha|buen|bueno|buena|buenos|buenas|mejor|mejores|nuevo|nueva|nuevos|nuevas|lugar|lugares|sitio|sitios|persona|personas|gente|tipo|si|se|su|sus',
    'le|la|les|l|un|une|des|de|du|d|ne|n|pas|aussi|très|plus|bon|bonne|bons|bonnes|meilleur|meilleure|meilleurs|meilleures|nouveau|nouvelle|nouveaux|nouvelles|endroit|endroits|lieu|lieux|personne|personnes|gens|s|se|son|sa|ses|t|y|c|ce|cette|qualifié|qualifiée',
    '的|之|个|個|一个|一個|一位|位|间|間|家|也|还|還|很|非常|更|最|最好的|最好|好|好的|不|了|着|地方|场所|場所|人|人士|者|地区|地區|类|類|等|方面|相关|相關|有关|有關',
    'der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines|von|vom|nicht|kein|keine|auch|sehr|mehr|gut|gute|guten|guter|gutes|beste|besten|bester|bestes|neu|neue|neuen|Ort|Orte|Person|Personen|Menschen|Leute|sich|es',
    'il|lo|la|i|gli|le|l|un|uno|una|di|del|della|dello|dell|dei|degli|delle|d|da|dal|dalla|al|alla|allo|all|ai|alle|non|anche|molto|più|buono|buona|buoni|buon|bravo|brava|bravi|migliore|migliori|nuovo|nuova|nuovi|nuove|posto|posti|luogo|luoghi|persona|persone|gente|si|se',
    'o|a|os|as|um|uma|uns|umas|de|do|da|dos|das|ao|à|aos|às|não|também|muito|muita|mais|bom|boa|bons|boas|melhor|melhores|novo|nova|novos|novas|lugar|lugares|local|locais|pessoa|pessoas|gente|se|seu|sua',
  ],
  // “Sur la Côte-Nord”: before a place we know. Before anything else it is “about”.
  on: ['', 'sur', '', '', 'su|sul|sulla|sull|sui|sulle', ''],
}

// Which part of a place somebody means, after “in” or “near”: “el centro de Toronto” is “downtown Toronto”. Same order.
// Chinese says it after the name (“多伦多市中心”), except for “大多伦多”. An article alone (“dans les Laurentides”) adds nothing.
export const PARTS = {
  '*': ['el|la|los|las|la ciudad de|ciudad de|la provincia de|provincia de', 'le|la|les|l|la ville de|ville de|la ville d|la municipalité de|la province de|province de|la province du|la province d', '',
    'der|die|das|den|dem|der Stadt|Stadt|der Provinz|Provinz', 'il|lo|la|l|gli|le|i|la città di|città di|la provincia di|provincia di|la provincia dell', 'o|a|os|as|a cidade de|cidade de|a cidade do|cidade do|a província de|província de|a província do'],
  'downtown *': ['el centro de|centro de|pleno centro de', 'le centre-ville de|centre-ville de|le centre-ville d|centre-ville d|le centre-ville|centre-ville|le centre de|centre de|plein centre de', '市中心|市區|市区|城中心',
    'der Innenstadt von|Innenstadt von|der Innenstadt|Innenstadt|dem Zentrum von|Zentrum von|dem Stadtzentrum von|Stadtzentrum von|der Stadtmitte von|Stadtmitte von', 'il centro di|centro di|il centro città di|pieno centro di|centro storico di', 'o centro de|centro de|o centro da|centro da|o centro do|centro do|pleno centro de'],
  'greater *': ['el gran|gran|el área metropolitana de|área metropolitana de|la zona metropolitana de|zona metropolitana de', 'le grand|grand|la grande région de|grande région de|l’agglomération de|la région métropolitaine de|région métropolitaine de', '大*',
    'dem Großraum|Großraum|der Metropolregion|Metropolregion', 'la grande|grande|l’area metropolitana di|area metropolitana di', 'a grande|grande|a região metropolitana de|região metropolitana de|a área metropolitana de|área metropolitana de'],
  '* area': ['el área de|área de|la zona de|zona de|los alrededores de|alrededores de|las afueras de|afueras de|las cercanías de', 'la banlieue de|banlieue de|la banlieue d|banlieue d|les environs de|les environs d|le secteur de|secteur de|les alentours de', '',
    'dem Raum|Raum|der Umgebung von|Umgebung von|der Gegend um|Gegend um', 'la zona di|zona di|l’area di|area di|i dintorni di|la periferia di|periferia di', 'a zona de|zona de|a área de|área de|os arredores de|arredores de|a periferia de|periferia de'],
  '* region': ['la región de|región de|el condado de|condado de', 'la région de|région de|la région d|région d|la région du|région du|la région des|région des|la région de la|la région de l|le comté de|comté de|le district de', '地区|地區|区域|區域',
    'der Region|Region|dem Landkreis|Landkreis', 'la regione di|regione di|la regione del|la contea di|contea di', 'a região de|região de|a região do|região do|a região da|região da|o condado de|condado de'],
  'northern *': ['el norte de|norte de|el norte del|la zona norte de|zona norte de', 'le nord de|nord de|le nord du|nord du|le nord de l|nord de l|le nord de la|nord de la|le nord d|nord d', '北部|北边|北邊|北区|北區',
    'dem Norden von|Norden von|dem nördlichen|nördlichen|Nord', 'il nord di|nord di|il nord dell|nord dell|il nord del|nord del|il nord della|nord della', 'o norte de|norte de|o norte do|norte do|o norte da|norte da|a zona norte de|zona norte de'],
  'southern *': ['el sur de|sur de|el sur del|la zona sur de|zona sur de', 'le sud de|sud de|le sud du|sud du|le sud de l|sud de l|le sud de la|sud de la|le sud d|sud d', '南部|南边|南邊|南区|南區',
    'dem Süden von|Süden von|dem südlichen|südlichen|Süd', 'il sud di|sud di|il sud dell|sud dell|il sud del|sud del|il sud della|sud della', 'o sul de|sul de|o sul do|sul do|o sul da|sul da|a zona sul de|zona sul de'],
  'eastern *': ['el este de|este de|el este del|la zona este de|zona este de', 'l’est de|est de|l’est du|est du|l’est de l|est de l|l’est de la|est de la|l’est d|est d', '东部|東部|东边|東邊|东区|東區',
    'dem Osten von|Osten von|dem östlichen|östlichen|Ost', 'l’est di|est di|l’est dell|est dell|l’est del|est del', 'o leste de|leste de|o leste do|leste do|o leste da|leste da|a zona leste de|zona leste de'],
  'western *': ['el oeste de|oeste de|el oeste del|la zona oeste de|zona oeste de', 'l’ouest de|ouest de|l’ouest du|ouest du|l’ouest de l|ouest de l|l’ouest de la|ouest de la|l’ouest d|ouest d', '西部|西边|西邊|西区|西區',
    'dem Westen von|Westen von|dem westlichen|westlichen|West', 'l’ovest di|ovest di|l’ovest dell|ovest dell|l’ovest del|ovest del', 'o oeste de|oeste de|o oeste do|oeste do|o oeste da|oeste da|a zona oeste de|zona oeste de'],
  '* Island': ['la isla de|isla de', 'l’île de|île de|l’île d|île d', '岛|島', 'der Insel|Insel', 'l’isola di|isola di', 'a ilha de|ilha de'],
  'University of *': ['la universidad de|universidad de|la universidad del|universidad del', 'l’université de|université de|l’université d|université d|l’université du', '大学|大學', 'der Universität|Universität|der Uni|Uni|der Universität von|Universität von',
    'l’università di|università di|l’università degli studi di|università degli studi di', 'a universidade de|universidade de|a universidade do|universidade do'],
  '* University': ['la universidad|universidad', 'l’université|université', '', '', 'l’università|università', 'a universidade|universidade'],
}
