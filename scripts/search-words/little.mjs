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
  near: ['cerca de|cerca del|cerca a|cerca|junto a|próximo a|próxima a|alrededor de', 'près de|près du|près d|près|proche de|proche du|proche d|proche|à côté de|à proximité de|autour de|aux alentours de|aux environs de', '靠近|临近|臨近',
    'nahe|nähe|in der Nähe von|nahe bei|rund um|unweit von', 'vicino a|vicino ad|vicino|nei pressi di|nelle vicinanze di|intorno a|nei dintorni di', 'perto de|perto do|perto da|perto|próximo a|próximo de|próximo ao|ao redor de|nas proximidades de'],
  // Before the name of a language.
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
    'busco|buscamos|busca|buscando|estoy buscando|estamos buscando|necesito|necesitamos|necesita|quiero|queremos|quisiera|me gustaría|encontrar|encuentra|encuentro|encuéntrame|muéstrame|consigo|conseguir|ayúdame a encontrar|dónde|donde|dónde hay|dónde puedo|hay|existe|existen|qué|que|quién|quien|cuál|cuáles|cómo|como|yo|soy|somos|estoy|está|están|es|son|sea|sean|tengo|tenemos|tiene|tienen|tenga|vivo|vivimos|me|nos|puedo|puede|pueden|pueda|puedan|podría|sabes de|conoces|algún|alguna|algunos|algunas|alguien|algo|cualquier|recomiendan|recomienda|entienda|entiende|entiendan|acabo de|hola|gracias|por favor|especializado en|especializada en|especializados en|especialista en|especialistas en|sobre',
    'je cherche|cherche|cherchons|je recherche|recherche|j’ai besoin de|j’ai besoin d|j’ai besoin|besoin de|besoin d|je voudrais|j’aimerais|je veux|trouver|trouve|trouvez|trouver un|où|où trouver|où puis-je trouver|y a-t-il|il y a|est-ce qu’il y a|existe|qui|que|qu|quoi|quel|quelle|quels|quelles|comment|je|j|suis|je suis|nous|nous sommes|est|sont|soit|j’ai|ai|avons|habite|j’habite|me|m|peux|peut|peuvent|puisse|pouvez|connaissez|connais|quelque|quelques|quelqu’un|quelque chose|recommandez|comprend|comprenne|comprennent|bonjour|merci|svp|s’il vous plaît|s’il te plaît|spécialisé en|spécialisée en|spécialisés en|spécialisé dans|spécialisée dans|spécialiste en|spécialiste de|spécialistes|sur',
    '我想找|想找|我要找|我在找|正在找|找|寻找|尋找|我需要|需要|我想|想要|我要|要|哪里有|哪裡有|哪里可以找到|哪裡可以找到|哪里|哪裡|哪儿|有没有|有沒有|帮我找|幫我找|请帮我找|請幫我找|请问|請問|请|請|推荐|推薦|求推荐|求推薦|搵|想搵|边度有|邊度有|有冇|我|我们|我們|我是|我有|是|可以|能|能够|能夠|会|會|什么|什麼|怎么|怎麼|如何|哪些|一些|谁|誰|谢谢|謝謝|你好|吗|嗎|呢|吧|关于|關於|了解|专门|專門|专业|專業',
    'ich suche|suche|suchen|wir suchen|ich brauche|brauche|brauchen|ich benötige|benötige|ich möchte|möchte|ich will|ich hätte gerne|finde|finden|gibt es|wo gibt es|wo finde ich|wo|wer|was|wie|welche|welcher|welches|zeig mir|hilf mir|kennst du|kennen Sie|ich|wir|mich|mir|uns|bin|ich bin|ist|sind|habe|hat|haben|kann|können|könnte|wohne|lebe|jemand|jemanden|etwas|irgendwo|irgendein|irgendeine|einige|versteht|verstehen|empfehlen|hallo|danke|bitte|spezialisiert auf|spezialisiert|Spezialist für|Spezialistin für|über|zu|zum|zur',
    'cerco|cerchiamo|sto cercando|cercasi|ho bisogno di|ho bisogno|bisogno di|mi serve|mi servono|vorrei|voglio|trovare|trovami|trova|dove|dove posso trovare|dove trovo|c’è|ci sono|c’è un|c’è una|esiste|che|chi|cosa|come|quale|quali|io|sono|siamo|è|sia|ho|ha|hanno|abbiamo|abito|vivo|mi|ci|posso|può|possono|possa|conosci|conoscete|qualche|qualcuno|qualcosa|alcuni|alcune|consigliate|capisca|capisce|ciao|grazie|per favore|specializzato in|specializzata in|specializzati in|specialista in|specialista di|specialisti in|su',
    'procuro|procuramos|estou procurando|estou à procura de|à procura de|busco|preciso de|preciso|precisamos|precisa de|quero|queremos|queria|gostaria de|gostaria|encontrar|encontro|achar|encontre|onde|onde encontro|onde tem|onde há|onde posso|tem|têm|há|existe|existem|que|quem|qual|quais|como|eu|sou|somos|estou|está|estão|é|são|seja|tenho|temos|tenha|moro|vivo|me|posso|pode|podem|possa|conhece|conhecem|algum|alguma|alguns|algumas|alguém|algo|qualquer|recomendam|entenda|entende|acabei de|olá|oi|obrigado|obrigada|por favor|especializado em|especializada em|especializados em|especialista em|especialistas em|sobre',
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
}
