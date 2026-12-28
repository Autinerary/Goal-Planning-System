import { phraseBook, unbroken } from './phrases.js'
import type { Find } from './phrases.js'

/**
 * ResourceHub UI copy only. A language is a choice, not a location. This file holds the first phrases, there from
 * the start and offline, and the ones with named slots. The rest are in lib/phrases/<language>.json, loaded when that
 * language is chosen.
 */
export const LANGUAGES = {
  en: 'English', es: 'Español', fr: 'Français', zh: '简体中文',
  de: 'Deutsch', it: 'Italiano', pt: 'Português',
} as const

export type Language = keyof typeof LANGUAGES

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && Object.hasOwn(LANGUAGES, value)
}

export function storedLanguage(value: unknown): Language {
  return isLanguage(value) ? value : 'en'
}

// The English literal is the key. Keep each translation beside it so a missing
// language is a type error, not an English string silently copied into six lists.
export const catalog = {
  'Language': { es: 'Idioma', fr: 'Langue', zh: '语言', de: 'Sprache', it: 'Lingua', pt: 'Idioma' },
  'Language and help': { es: 'Idioma y ayuda', fr: 'Langue et aide', zh: '语言和帮助', de: 'Sprache und Hilfe', it: 'Lingua e aiuto', pt: 'Idioma e ajuda' },
  'Translated by AI. Listings and posts stay as written.': {
    es: 'Traducido por IA. Las fichas y publicaciones se quedan como se escribieron.', fr: 'Traduit par une IA. Les fiches et les publications restent telles qu’écrites.', zh: '由人工智能翻译。条目和帖子保持原文。',
    de: 'Von einer KI übersetzt. Einträge und Beiträge bleiben im Original.', it: 'Tradotto da un’IA. Schede e post restano come sono stati scritti.', pt: 'Traduzido por IA. As fichas e publicações ficam como foram escritas.',
  },
  'Skip to main content': { es: 'Ir al contenido principal', fr: 'Aller au contenu principal', zh: '跳到主要内容', de: 'Zum Hauptinhalt springen', it: 'Vai al contenuto principale', pt: 'Ir para o conteúdo principal' },
  'Main navigation': { es: 'Navegación principal', fr: 'Navigation principale', zh: '主导航', de: 'Hauptnavigation', it: 'Navigazione principale', pt: 'Navegação principal' },
  'ResourceHub Home': { es: 'Inicio de ResourceHub', fr: 'Accueil de ResourceHub', zh: 'ResourceHub 首页', de: 'ResourceHub-Startseite', it: 'Pagina iniziale di ResourceHub', pt: 'Página inicial do ResourceHub' },
  'by Autinerary': { es: 'de Autinerary', fr: 'par Autinerary', zh: '由 Autinerary 提供', de: 'von Autinerary', it: 'di Autinerary', pt: 'por Autinerary' },
  'Home': { es: 'Inicio', fr: 'Accueil', zh: '首页', de: 'Startseite', it: 'Pagina iniziale', pt: 'Início' },
  'Open menu': { es: 'Abrir menú', fr: 'Ouvrir le menu', zh: '打开菜单', de: 'Menü öffnen', it: 'Apri il menu', pt: 'Abrir menu' },
  'Close menu': { es: 'Cerrar menú', fr: 'Fermer le menu', zh: '关闭菜单', de: 'Menü schließen', it: 'Chiudi il menu', pt: 'Fechar menu' },
  'Search': { es: 'Buscar', fr: 'Rechercher', zh: '搜索', de: 'Suchen', it: 'Cerca', pt: 'Pesquisar' },
  'Services': { es: 'Servicios', fr: 'Services', zh: '服务', de: 'Angebote', it: 'Servizi', pt: 'Serviços' },
  'Shop': { es: 'Tienda', fr: 'Boutique', zh: '商店', de: 'Laden', it: 'Negozio', pt: 'Loja' },
  'Ask other parents': { es: 'Pregunta a otras familias', fr: 'Demander à d’autres parents', zh: '询问其他家长', de: 'Andere Eltern fragen', it: 'Chiedi ad altri genitori', pt: 'Pergunte a outros pais' },
  'Visuals': { es: 'Arte', fr: 'Œuvres', zh: '艺术作品', de: 'Kunst', it: 'Arte', pt: 'Arte' },
  'Saved': { es: 'Guardados', fr: 'Favoris', zh: '已收藏', de: 'Gespeichert', it: 'Salvati', pt: 'Salvos' },
  'Resource Manager': { es: 'Gestor de recursos', fr: 'Gestion des ressources', zh: '资源管理', de: 'Ressourcen verwalten', it: 'Gestione risorse', pt: 'Gerenciar recursos' },
  'Rate resources': { es: 'Valorar recursos', fr: 'Évaluer des ressources', zh: '评价资源', de: 'Ressourcen bewerten', it: 'Valuta le risorse', pt: 'Avaliar recursos' },
  'Rate': { es: 'Valorar', fr: 'Évaluer', zh: '评价', de: 'Bewerten', it: 'Valuta', pt: 'Avaliar' },
  'Admin': { es: 'Administración', fr: 'Administration', zh: '管理', de: 'Verwaltung', it: 'Gestione', pt: 'Administração' },
  'Recommend a service': { es: 'Recomendar un servicio', fr: 'Recommander un service', zh: '推荐服务', de: 'Angebot empfehlen', it: 'Consiglia un servizio', pt: 'Recomendar um serviço' },
  'Recommend': { es: 'Recomendar', fr: 'Recommander', zh: '推荐', de: 'Empfehlen', it: 'Consiglia', pt: 'Recomendar' },
  'Back to Hare World': { es: 'Volver a Hare World', fr: 'Retour à Hare World', zh: '返回 Hare World', de: 'Zurück zu Hare World', it: 'Torna a Hare World', pt: 'Voltar ao Hare World' },
  'My plan in Hurtle': { es: 'Mi plan en Hurtle', fr: 'Mon plan dans Hurtle', zh: '我在 Hurtle 的计划', de: 'Mein Plan in Hurtle', it: 'Il mio piano su Hurtle', pt: 'Meu plano no Hurtle' },
  'My plan': { es: 'Mi plan', fr: 'Mon plan', zh: '我的计划', de: 'Mein Plan', it: 'Il mio piano', pt: 'Meu plano' },
  'Show all': { es: 'Ver todo', fr: 'Tout afficher', zh: '显示全部', de: 'Alles anzeigen', it: 'Mostra tutto', pt: 'Mostrar tudo' },
  'Show all of ResourceHub': { es: 'Ver todo ResourceHub', fr: 'Afficher tout ResourceHub', zh: '显示 ResourceHub 全部内容', de: 'Ganz ResourceHub anzeigen', it: 'Mostra tutto ResourceHub', pt: 'Mostrar todo o ResourceHub' },
  'Parent view': { es: 'Vista para familias', fr: 'Vue parents', zh: '家长视图', de: 'Elternansicht', it: 'Vista genitori', pt: 'Visão dos pais' },
  'Tidbits settings': { es: 'Ajustes de Tidbits', fr: 'Paramètres de Tidbits', zh: 'Tidbits 设置', de: 'Tidbits-Einstellungen', it: 'Impostazioni di Tidbits', pt: 'Configurações do Tidbits' },
  'Accessibility settings': { es: 'Ajustes de accesibilidad', fr: 'Paramètres d’accessibilité', zh: '无障碍设置', de: 'Barrierefreiheit einstellen', it: 'Impostazioni di accessibilità', pt: 'Configurações de acessibilidade' },
  'User': { es: 'Usuario', fr: 'Utilisateur', zh: '用户', de: 'Benutzer', it: 'Utente', pt: 'Usuário' },

  // Navigation descriptions in Info Mode.
  'Search everything at once: services, products and Tidbits.': {
    es: 'Busca servicios, productos y Tidbits a la vez.', fr: 'Recherchez des services, des produits et des Tidbits en même temps.', zh: '同时搜索服务、产品和 Tidbits。',
    de: 'Angebote, Produkte und Tidbits gleichzeitig durchsuchen.', it: 'Cerca servizi, prodotti e Tidbits in una sola volta.', pt: 'Pesquise serviços, produtos e Tidbits de uma só vez.',
  },
  'Find services near you, with filters for norms, cost, waits and more.': {
    es: 'Encuentra servicios cercanos y filtra por características, coste, tiempo de espera y más.', fr: 'Trouvez des services à proximité et filtrez par profil, coût, temps d’attente et plus.', zh: '查找附近的服务，可按特征、费用、等候时间等筛选。',
    de: 'Angebote in der Nähe finden und nach Merkmalen, Kosten, Wartezeiten und mehr filtern.', it: 'Trova servizi vicini e filtra per caratteristiche, costo, attesa e altro.', pt: 'Encontre serviços próximos e filtre por características, custo, espera e mais.',
  },
  'Products, with filters like tagless, fragrance-free and quiet.': {
    es: 'Productos con filtros como «sin etiquetas», «sin fragancia» y «tranquilo».', fr: 'Des produits avec des filtres comme « sans étiquette », « sans parfum » et « discret ».', zh: '产品，可按“无标签”“无香精”“安静”等条件筛选。',
    de: 'Produkte mit Filtern wie „ohne Etikett“, „ohne Duftstoffe“ und „ruhig“.', it: 'Prodotti con filtri come «senza etichette», «senza profumo» e «tranquillo».', pt: 'Produtos com filtros como “sem etiqueta”, “sem fragrância” e “tranquilo”.',
  },
  'Tidbits: short pieces and questions from people who have been there.': {
    es: 'Tidbits: textos breves y preguntas de personas con experiencia directa.', fr: 'Tidbits : des textes courts et des questions de personnes qui ont vécu ces situations.', zh: 'Tidbits：有亲身经历的人分享的短文和问题。',
    de: 'Tidbits: kurze Beiträge und Fragen von Menschen mit eigener Erfahrung.', it: 'Tidbits: brevi testi e domande di chi ha vissuto queste esperienze.', pt: 'Tidbits: textos curtos e perguntas de quem já passou por isso.',
  },
  'Real art by people in the community. No AI-generated art.': {
    es: 'Arte creado por la comunidad, no por IA.', fr: 'Des œuvres créées par la communauté, pas par l’IA.', zh: '社区成员创作的艺术作品，不含人工智能生成的作品。',
    de: 'Kunst aus der Community, nicht von KI erzeugt.', it: 'Opere della comunità, non generate dall’IA.', pt: 'Arte criada pela comunidade, não por IA.',
  },
  'Your saved services, and the team you are building.': {
    es: 'Tus servicios guardados y el equipo que estás formando.', fr: 'Vos services enregistrés et l’équipe que vous constituez.', zh: '你收藏的服务和正在组建的团队。',
    de: 'Deine gespeicherten Angebote und das Team, das du aufbaust.', it: 'I servizi salvati e il gruppo che stai formando.', pt: 'Seus serviços salvos e a equipe que você está formando.',
  },
  'Rate services you have used, so others can choose well.': {
    es: 'Valora los servicios que has usado para ayudar a otros a elegir.', fr: 'Évaluez les services que vous avez utilisés pour aider les autres à choisir.', zh: '评价你用过的服务，帮助他人做选择。',
    de: 'Bewerte genutzte Angebote, um anderen die Wahl zu erleichtern.', it: 'Valuta i servizi usati per aiutare gli altri a scegliere.', pt: 'Avalie os serviços que usou para ajudar outras pessoas a escolher.',
  },
  'Admin dashboard.': { es: 'Panel de administración.', fr: 'Tableau de bord de gestion.', zh: '管理面板。', de: 'Verwaltungsübersicht.', it: 'Pannello di amministrazione.', pt: 'Painel de administração.' },
  'Recommend a service ResourceHub should list.': {
    es: 'Recomienda un servicio para incluirlo en ResourceHub.', fr: 'Recommandez un service à ajouter à ResourceHub.', zh: '推荐值得收录到 ResourceHub 的服务。',
    de: 'Ein Angebot für die Aufnahme in ResourceHub empfehlen.', it: 'Consiglia un servizio da inserire in ResourceHub.', pt: 'Recomende um serviço para incluir no ResourceHub.',
  },
  'Opens your plan in Autinerary.': { es: 'Abre tu plan en Autinerary.', fr: 'Ouvre votre plan dans Autinerary.', zh: '在 Autinerary 中打开你的计划。', de: 'Öffnet deinen Plan in Autinerary.', it: 'Apre il tuo piano su Autinerary.', pt: 'Abre seu plano no Autinerary.' },
  'Shows everything in ResourceHub: the shop, rating lists, art and more.': {
    es: 'Muestra todo ResourceHub: tienda, listas de valoraciones, arte y más.', fr: 'Affiche tout ResourceHub : boutique, classements, œuvres et plus.', zh: '显示 ResourceHub 全部内容，包括商店、评分榜和艺术作品等。',
    de: 'Zeigt ganz ResourceHub: Laden, Bewertungslisten, Kunst und mehr.', it: 'Mostra tutto ResourceHub: negozio, classifiche, arte e altro.', pt: 'Mostra todo o ResourceHub: loja, listas de avaliações, arte e mais.',
  },
  'Back to the shorter ResourceHub for parents.': {
    es: 'Vuelve a la versión simplificada de ResourceHub para familias.', fr: 'Retour à la version simplifiée de ResourceHub pour les parents.', zh: '返回为家长精简的 ResourceHub。',
    de: 'Zurück zur kurzen Elternansicht von ResourceHub.', it: 'Torna alla versione semplificata di ResourceHub per genitori.', pt: 'Volta à versão simplificada do ResourceHub para os pais.',
  },

  // Help and assistant controls. Never look up a conversation or response.
  'Talk to someone now': { es: 'Habla con alguien ahora', fr: 'Parler à quelqu’un maintenant', zh: '现在就找人聊聊', de: 'Jetzt mit jemandem sprechen', it: 'Parla subito con qualcuno', pt: 'Fale com alguém agora' },
  'Help right now': { es: 'Ayuda inmediata', fr: 'Aide immédiate', zh: '立即求助', de: 'Soforthilfe', it: 'Aiuto immediato', pt: 'Ajuda imediata' },
  'Ask the assistant': { es: 'Pregunta al asistente', fr: 'Interroger l’assistant', zh: '询问助手', de: 'Assistenten fragen', it: 'Chiedi all’assistente', pt: 'Pergunte ao assistente' },
  'Close chat': { es: 'Cerrar el chat', fr: 'Fermer la discussion', zh: '关闭聊天', de: 'Chat schließen', it: 'Chiudi la chat', pt: 'Fechar conversa' },
  'Send': { es: 'Enviar', fr: 'Envoyer', zh: '发送', de: 'Senden', it: 'Invia', pt: 'Enviar' },
  'Ask a question…': { es: 'Haz una pregunta…', fr: 'Posez une question…', zh: '提出问题…', de: 'Stell eine Frage…', it: 'Fai una domanda…', pt: 'Faça uma pergunta…' },
  'Assistant': { es: 'Asistente', fr: 'Assistant virtuel', zh: '助手', de: 'Assistent', it: 'Assistente', pt: 'Assistente' },
  'AI chat is unavailable right now. Please try again.': {
    es: 'El chat con IA no está disponible ahora. Inténtalo de nuevo.', fr: 'La discussion avec l’IA est indisponible pour le moment. Veuillez réessayer.', zh: '人工智能聊天暂时不可用，请重试。',
    de: 'Der KI-Chat ist gerade nicht verfügbar. Bitte versuche es erneut.', it: 'La chat con IA non è disponibile al momento. Riprova.', pt: 'A conversa com IA está indisponível agora. Tente novamente.',
  },
  'Please sign in again to use the assistant.': {
    es: 'Vuelve a iniciar sesión para usar el asistente.', fr: 'Veuillez vous reconnecter pour utiliser l’assistant.', zh: '请重新登录后再使用助手。',
    de: 'Melde dich erneut an, um den Assistenten zu nutzen.', it: 'Accedi di nuovo per usare l’assistente.', pt: 'Entre novamente para usar o assistente.',
  },
  'Chat limit reached. Please try again later.': {
    es: 'Has alcanzado el límite del chat. Inténtalo más tarde.', fr: 'Limite de discussion atteinte. Veuillez réessayer plus tard.', zh: '已达到聊天上限，请稍后再试。',
    de: 'Chat-Limit erreicht. Bitte versuche es später erneut.', it: 'Hai raggiunto il limite della chat. Riprova più tardi.', pt: 'Limite de conversa atingido. Tente mais tarde.',
  },
  'No-AI mode is on. Chat is off.': {
    es: 'El modo sin IA está activado. El chat está desactivado.', fr: 'Le mode sans IA est activé. La discussion est désactivée.', zh: '已开启无人工智能模式，聊天已关闭。',
    de: 'Der Modus ohne KI ist aktiv. Der Chat ist aus.', it: 'La modalità senza IA è attiva. La chat è disattivata.', pt: 'O modo sem IA está ativado. A conversa está desativada.',
  },
  'Chat is off for accounts under 18. You can still use Search.': {
    es: 'El chat está desactivado para menores de 18 años. Puedes seguir usando Buscar.', fr: 'La discussion est désactivée pour les moins de 18 ans. Vous pouvez toujours utiliser la recherche.', zh: '未满 18 岁的用户无法聊天，仍可使用搜索功能。',
    de: 'Für Personen unter 18 ist der Chat aus. Du kannst die Suche weiterhin nutzen.', it: 'La chat è disattivata per i minori di 18 anni. Puoi continuare a usare la ricerca.', pt: 'A conversa está desativada para menores de 18 anos. Você ainda pode usar a pesquisa.',
  },
  'Help me plan what to ask a service': {
    es: 'Ayúdame a preparar preguntas para un servicio', fr: 'Aide-moi à préparer des questions à poser à un service', zh: '帮我想想该向服务机构问些什么',
    de: 'Hilf mir, Fragen an einen Anbieter vorzubereiten', it: 'Aiutami a preparare le domande da fare a un servizio', pt: 'Ajude-me a planejar o que perguntar a um serviço',
  },
  'Help me write a short tip from my own experience': {
    es: 'Ayúdame a escribir un consejo breve basado en mi experiencia', fr: 'Aide-moi à rédiger un bref conseil tiré de mon expérience', zh: '帮我根据自己的经历写一条简短的建议',
    de: 'Hilf mir, einen kurzen Tipp aus eigener Erfahrung zu schreiben', it: 'Aiutami a scrivere un breve consiglio basato sulla mia esperienza', pt: 'Ajude-me a escrever uma dica curta com base na minha experiência',
  },
  'What should I look for in a resource for sensory sensitivities?': {
    es: '¿En qué debo fijarme al buscar un recurso para la sensibilidad sensorial?', fr: 'Que rechercher dans une ressource adaptée aux sensibilités sensorielles ?', zh: '寻找适合感官敏感者的资源时，我应该注意什么？',
    de: 'Worauf sollte ich bei einem Angebot für Menschen mit sensorischen Empfindlichkeiten achten?', it: 'Cosa dovrei cercare in una risorsa per le sensibilità sensoriali?', pt: 'O que devo procurar em um recurso para sensibilidades sensoriais?',
  },
  'Autinerary’s assistant': { es: 'Asistente de Autinerary', fr: 'Assistant d’Autinerary', zh: 'Autinerary 助手', de: 'Assistent von Autinerary', it: 'Assistente di Autinerary', pt: 'Assistente do Autinerary' },

  // Footer
  'Listen, and a note for today': { es: 'Escucha y lee la nota de hoy', fr: 'Écoute et note du jour', zh: '朗读和今日寄语', de: 'Vorlesen und Tagesnotiz', it: 'Ascolto e nota di oggi', pt: 'Leitura em voz alta e nota de hoje' },
  'Listen to this page': { es: 'Escuchar esta página', fr: 'Écouter cette page', zh: '朗读此页', de: 'Diese Seite vorlesen', it: 'Ascolta questa pagina', pt: 'Ouvir esta página' },
  'Places, services and products for neurodivergent people and the people who support them.': {
    es: 'Lugares, servicios y productos para personas neurodivergentes y quienes las apoyan.', fr: 'Des lieux, services et produits pour les personnes neurodivergentes et celles qui les accompagnent.', zh: '为神经多样性人群及其支持者提供的场所、服务和产品。',
    de: 'Orte, Angebote und Produkte für neurodivergente Menschen und alle, die sie unterstützen.', it: 'Luoghi, servizi e prodotti per le persone neurodivergenti e per chi le sostiene.', pt: 'Locais, serviços e produtos para pessoas neurodivergentes e quem as apoia.',
  },
  'See how people with different experiences rated each resource.': {
    es: 'Consulta cómo valoraron cada recurso personas con distintas experiencias.', fr: 'Découvrez comment des personnes aux expériences variées ont évalué chaque ressource.', zh: '查看有不同经历的人如何评价每项资源。',
    de: 'Sieh dir an, wie Menschen mit unterschiedlichen Erfahrungen die Ressourcen bewertet haben.', it: 'Scopri come persone con esperienze diverse hanno valutato ogni risorsa.', pt: 'Veja como pessoas com experiências diferentes avaliaram cada recurso.',
  },
  'All rights reserved.': { es: 'Todos los derechos reservados.', fr: 'Tous droits réservés.', zh: '保留所有权利。', de: 'Alle Rechte vorbehalten.', it: 'Tutti i diritti riservati.', pt: 'Todos os direitos reservados.' },
  'Quick Links': { es: 'Enlaces rápidos', fr: 'Liens rapides', zh: '快捷链接', de: 'Schnellzugriff', it: 'Collegamenti rapidi', pt: 'Links rápidos' },
  'Search Resources': { es: 'Buscar recursos', fr: 'Rechercher des ressources', zh: '搜索资源', de: 'Ressourcen suchen', it: 'Cerca risorse', pt: 'Pesquisar recursos' },
  'Recommend Resource': { es: 'Recomendar un recurso', fr: 'Recommander une ressource', zh: '推荐资源', de: 'Ressource empfehlen', it: 'Consiglia una risorsa', pt: 'Recomendar recurso' },
  'Near a college or university': { es: 'Cerca de un centro de educación superior', fr: 'Près d’un collège ou d’une université', zh: '在高校附近', de: 'In der Nähe einer Hochschule', it: 'Vicino a un’università o a un college', pt: 'Perto de uma faculdade ou universidade' },
  'Support': { es: 'Ayuda', fr: 'Assistance', zh: '支持', de: 'Hilfe', it: 'Assistenza', pt: 'Suporte' },
  'Contact us': { es: 'Contáctanos', fr: 'Nous joindre', zh: '联系我们', de: 'Kontakt', it: 'Contattaci', pt: 'Fale conosco' },
  'Send feedback': { es: 'Enviar comentarios', fr: 'Donner votre avis', zh: '发送反馈', de: 'Rückmeldung geben', it: 'Invia un commento', pt: 'Enviar comentários' },
  'Privacy Policy': { es: 'Política de privacidad', fr: 'Politique de confidentialité', zh: '隐私政策', de: 'Datenschutzerklärung', it: 'Informativa sulla privacy', pt: 'Política de privacidade' },
  'Terms and Conditions': { es: 'Términos y condiciones', fr: 'Conditions d’utilisation', zh: '条款和条件', de: 'Nutzungsbedingungen', it: 'Termini e condizioni', pt: 'Termos e condições' },
  'About and contact': { es: 'Información y contacto', fr: 'À propos et contact', zh: '关于我们和联系方式', de: 'Über uns und Kontakt', it: 'Informazioni e contatti', pt: 'Sobre e contato' },
  'Cookies': { es: 'Cookies', fr: 'Témoins', zh: 'Cookie', de: 'Cookies', it: 'Cookie', pt: 'Cookies' },
  'Refunds': { es: 'Reembolsos', fr: 'Remboursements', zh: '退款', de: 'Erstattungen', it: 'Rimborsi', pt: 'Reembolsos' },
  'Delete my data': { es: 'Eliminar mis datos', fr: 'Supprimer mes données', zh: '删除我的数据', de: 'Meine Daten löschen', it: 'Elimina i miei dati', pt: 'Excluir meus dados' },
  'Credits and licences': { es: 'Créditos y licencias', fr: 'Crédits et licences', zh: '致谢与许可', de: 'Mitwirkende und Lizenzen', it: 'Crediti e licenze', pt: 'Créditos e licenças' },
  'Cookie settings': { es: 'Ajustes de cookies', fr: 'Paramètres des témoins', zh: 'Cookie 设置', de: 'Cookie-Einstellungen', it: 'Impostazioni dei cookie', pt: 'Configurações de cookies' },

  // Search controls and applied filters. Values, including URL parameters, stay unchanged.
  'Search...': { es: 'Buscar...', fr: 'Rechercher...', zh: '搜索…', de: 'Suchen...', it: 'Cerca...', pt: 'Pesquisar...' },
  'Search resources': { es: 'Buscar recursos', fr: 'Rechercher des ressources', zh: '搜索资源', de: 'Ressourcen suchen', it: 'Cerca risorse', pt: 'Pesquisar recursos' },
  'Clear search': { es: 'Borrar búsqueda', fr: 'Effacer la recherche', zh: '清除搜索内容', de: 'Suche löschen', it: 'Cancella la ricerca', pt: 'Limpar pesquisa' },
  'Search suggestions': { es: 'Sugerencias de búsqueda', fr: 'Suggestions de recherche', zh: '搜索建议', de: 'Suchvorschläge', it: 'Suggerimenti di ricerca', pt: 'Sugestões de pesquisa' },
  'Loading suggestions...': { es: 'Cargando sugerencias...', fr: 'Chargement des suggestions...', zh: '正在加载建议…', de: 'Vorschläge werden geladen...', it: 'Caricamento suggerimenti...', pt: 'Carregando sugestões...' },
  'No suggestions found': { es: 'No hay sugerencias', fr: 'Aucune suggestion', zh: '未找到建议', de: 'Keine Vorschläge gefunden', it: 'Nessun suggerimento trovato', pt: 'Nenhuma sugestão encontrada' },
  'Find services': { es: 'Buscar servicios', fr: 'Trouver des services', zh: '查找服务', de: 'Angebote finden', it: 'Trova servizi', pt: 'Encontrar serviços' },
  'What do you need?': { es: '¿Qué necesitas?', fr: 'De quoi avez-vous besoin ?', zh: '你需要什么？', de: 'Was brauchst du?', it: 'Di cosa hai bisogno?', pt: 'Do que você precisa?' },
  'Search for services and products': { es: 'Buscar servicios y productos', fr: 'Rechercher des services et des produits', zh: '搜索服务和产品', de: 'Angebote und Produkte suchen', it: 'Cerca servizi e prodotti', pt: 'Pesquisar serviços e produtos' },
  'Filters': { es: 'Filtros', fr: 'Filtres', zh: '筛选', de: 'Filter', it: 'Filtri', pt: 'Filtros' },
  'Filters: {count} on': { es: 'Filtros activos: {count}', fr: 'Filtres activés : {count}', zh: '已启用 {count} 个筛选条件', de: 'Filter: {count} aktiv', it: 'Filtri attivi: {count}', pt: 'Filtros ativos: {count}' },
  'Applied filters': { es: 'Filtros aplicados', fr: 'Filtres appliqués', zh: '已应用的筛选条件', de: 'Angewendete Filter', it: 'Filtri applicati', pt: 'Filtros aplicados' },
  '(remove)': { es: '(quitar)', fr: '(retirer)', zh: '（移除）', de: '(entfernen)', it: '(rimuovi)', pt: '(remover)' },
  'Clear all filters': { es: 'Borrar todos los filtros', fr: 'Effacer tous les filtres', zh: '清除所有筛选条件', de: 'Alle Filter löschen', it: 'Cancella tutti i filtri', pt: 'Limpar todos os filtros' },
  'Close filters': { es: 'Cerrar filtros', fr: 'Fermer les filtres', zh: '关闭筛选', de: 'Filter schließen', it: 'Chiudi i filtri', pt: 'Fechar filtros' },
  'Results': { es: 'Resultados', fr: 'Résultats', zh: '结果', de: 'Ergebnisse', it: 'Risultati', pt: 'Resultados' },
  'View results': { es: 'Ver resultados', fr: 'Voir les résultats', zh: '查看结果', de: 'Ergebnisse anzeigen', it: 'Vedi risultati', pt: 'Ver resultados' },
  'Free': { es: 'Gratis', fr: 'Gratuit', zh: '免费', de: 'Kostenlos', it: 'Gratis', pt: 'Gratuito' },
  'Paid': { es: 'De pago', fr: 'Payant', zh: '收费', de: 'Kostenpflichtig', it: 'A pagamento', pt: 'Pago' },
  'Online': { es: 'En línea', fr: 'En ligne', zh: '线上', de: 'Online', it: 'Online', pt: 'Online' },
  'Short wait': { es: 'Espera corta', fr: 'Attente courte', zh: '等候时间短', de: 'Kurze Wartezeit', it: 'Attesa breve', pt: 'Espera curta' },
  'Therapy: {type}': { es: 'Terapia: {type}', fr: 'Thérapie : {type}', zh: '疗法：{type}', de: 'Therapie: {type}', it: 'Terapia: {type}', pt: 'Terapia: {type}' },
  'Source: {source}': { es: 'Fuente: {source}', fr: 'Source : {source}', zh: '来源：{source}', de: 'Quelle: {source}', it: 'Fonte: {source}', pt: 'Fonte: {source}' },
  'Trending today': { es: 'Tendencia de hoy', fr: 'Tendance du jour', zh: '今日热门', de: 'Heute im Trend', it: 'Di tendenza oggi', pt: 'Em alta hoje' },
  'Trending this week': { es: 'Tendencia de la semana', fr: 'Tendance de la semaine', zh: '本周热门', de: 'Diese Woche im Trend', it: 'Di tendenza questa settimana', pt: 'Em alta nesta semana' },
  'Trending this month': { es: 'Tendencia del mes', fr: 'Tendance du mois', zh: '本月热门', de: 'Diesen Monat im Trend', it: 'Di tendenza questo mese', pt: 'Em alta neste mês' },
  'Trending this year': { es: 'Tendencia del año', fr: 'Tendance de l’année', zh: '今年热门', de: 'Dieses Jahr im Trend', it: 'Di tendenza quest’anno', pt: 'Em alta neste ano' },
  'Up to ${price}': { es: 'Hasta ${price}', fr: 'Jusqu’à {price} $', zh: '最高 ${price}', de: 'Bis {price} $', it: 'Fino a {price} $', pt: 'Até ${price}' },
  'From ${price}': { es: 'Desde ${price}', fr: 'À partir de {price} $', zh: '最低 ${price}', de: 'Ab {price} $', it: 'Da {price} $', pt: 'A partir de ${price}' },
  '{rating}+ stars': { es: '{rating} estrellas o más', fr: '{rating} étoiles ou plus', zh: '{rating} 星及以上', de: 'Ab {rating} Sternen', it: 'Almeno {rating} stelle', pt: '{rating} estrelas ou mais' },
  'Rating: {rating}+ stars': { es: 'Valoración: {rating} estrellas o más', fr: 'Note : {rating} étoiles ou plus', zh: '评分：{rating} 星及以上', de: 'Bewertung: ab {rating} Sternen', it: 'Valutazione: almeno {rating} stelle', pt: 'Avaliação: {rating} estrelas ou mais' },
  'Within {km} km': { es: 'En un radio de {km} km', fr: 'Dans un rayon de {km} km', zh: '{km} 公里以内', de: 'Im Umkreis von {km} km', it: 'Entro {km} km', pt: 'Em um raio de {km} km' },
  'Education': { es: 'Educación', fr: 'Éducation', zh: '教育', de: 'Bildung', it: 'Istruzione', pt: 'Educação' },
  'Career': { es: 'Carrera profesional', fr: 'Carrière', zh: '职业发展', de: 'Beruf', it: 'Carriera', pt: 'Carreira' },
  'Funding resources': { es: 'Recursos de financiación', fr: 'Ressources de financement', zh: '资助资源', de: 'Finanzierungshilfen', it: 'Risorse finanziarie', pt: 'Recursos de financiamento' },
  'Support for parents': { es: 'Apoyo para familias', fr: 'Soutien aux parents', zh: '家长支持', de: 'Unterstützung für Eltern', it: 'Sostegno ai genitori', pt: 'Apoio aos pais' },
  'Provides medical diagnosis': { es: 'Ofrece diagnóstico médico', fr: 'Fournit un diagnostic médical', zh: '提供医学诊断', de: 'Stellt medizinische Diagnosen', it: 'Fornisce diagnosi mediche', pt: 'Oferece diagnóstico médico' },
  'Respite care': { es: 'Cuidado de relevo', fr: 'Services de répit', zh: '喘息照护', de: 'Entlastungspflege', it: 'Assistenza di sollievo', pt: 'Cuidados de descanso para cuidadores' },
  'Recreational activities': { es: 'Actividades recreativas', fr: 'Activités de loisirs', zh: '休闲活动', de: 'Freizeitaktivitäten', it: 'Attività ricreative', pt: 'Atividades recreativas' },
  'For siblings': { es: 'Para hermanos y hermanas', fr: 'Pour les frères et sœurs', zh: '给兄弟姐妹', de: 'Für Geschwister', it: 'Per fratelli e sorelle', pt: 'Para irmãos e irmãs' },

  // Search feedback and location notices. Place names and counts use slots.
  'Loading services…': { es: 'Cargando servicios…', fr: 'Chargement des services…', zh: '正在加载服务…', de: 'Angebote werden geladen…', it: 'Caricamento dei servizi…', pt: 'Carregando serviços…' },
  'Searching…': { es: 'Buscando…', fr: 'Recherche en cours…', zh: '正在搜索…', de: 'Suche läuft…', it: 'Ricerca in corso…', pt: 'Pesquisando…' },
  'Checking listings in {place}, not your saved location. Edit the place in your search to change it.': {
    es: 'Buscamos en {place}, no en tu ubicación guardada. Cambia el lugar en tu búsqueda para buscar en otra zona.', fr: 'Recherche à {place}, et non à votre emplacement enregistré. Modifiez le lieu dans votre recherche pour le changer.', zh: '正在查找{place}的条目，而不是你保存的地点。要更改地点，请修改搜索中的地名。',
    de: 'Wir suchen in {place}, nicht an deinem gespeicherten Standort. Ändere den Ort in deiner Suche, um woanders zu suchen.', it: 'Cerchiamo a {place}, non nella posizione salvata. Modifica il luogo nella ricerca per cambiarlo.', pt: 'Buscando em {place}, não no local salvo. Altere o lugar na pesquisa para mudar a área.',
  },
  'Checking listings in your saved country ({country}). Type a different place to change it.': {
    es: 'Buscamos en tu país guardado ({country}). Escribe otro lugar para cambiarlo.', fr: 'Recherche dans votre pays enregistré ({country}). Saisissez un autre lieu pour changer de zone.', zh: '正在查找已保存的国家或地区（{country}）内的条目。输入其他地点即可更改。',
    de: 'Wir suchen in deinem gespeicherten Land ({country}). Gib einen anderen Ort ein, um das zu ändern.', it: 'Cerchiamo nel paese salvato ({country}). Scrivi un altro luogo per cambiarlo.', pt: 'Buscando no país salvo ({country}). Digite outro lugar para mudar a área.',
  },
  'Include a city and country in your search to check local listings.': {
    es: 'Incluye la ciudad y el país en la búsqueda para ver opciones locales.', fr: 'Précisez la ville et le pays dans votre recherche pour voir les offres locales.', zh: '请在搜索中输入城市和国家或地区，以查看当地条目。',
    de: 'Gib in der Suche Stadt und Land an, um Angebote vor Ort zu finden.', it: 'Indica città e paese nella ricerca per vedere le offerte locali.', pt: 'Inclua a cidade e o país na busca para ver opções locais.',
  },
  'Each of these mentions what you asked for. Check fit and eligibility with the service.': {
    es: 'Cada resultado menciona lo que pediste. Confirma con el servicio si es adecuado y si cumples los requisitos.', fr: 'Chaque fiche mentionne ce que vous cherchez. Vérifiez auprès du service s’il vous convient et si vous êtes admissible.', zh: '每个条目都提到了你要找的内容。请向服务机构确认是否合适及你是否符合条件。',
    de: 'Jeder Eintrag nennt, wonach du suchst. Frag beim Anbieter nach, ob das Angebot passt und du die Voraussetzungen erfüllst.', it: 'Ogni voce cita quello che hai chiesto. Verifica con il servizio se è adatto e se hai i requisiti.', pt: 'Cada resultado menciona o que você pediu. Confirme com o serviço se ele é adequado e se você atende aos requisitos.',
  },
  'Showing {start}–{end} of {total}': { es: 'Mostrando {start}–{end} de {total}', fr: 'Résultats {start} à {end} sur {total}', zh: '共 {total} 条，显示第 {start}–{end} 条', de: 'Ergebnisse {start}–{end} von {total}', it: 'Risultati {start}–{end} di {total}', pt: 'Mostrando {start}–{end} de {total}' },
  'No more listings on this page. Show the first page.': {
    es: 'No hay más resultados en esta página. Ir a la primera página.', fr: 'Plus de résultats sur cette page. Afficher la première page.', zh: '此页没有更多条目。查看第一页。',
    de: 'Keine weiteren Einträge auf dieser Seite. Erste Seite anzeigen.', it: 'Non ci sono altre voci in questa pagina. Mostra la prima pagina.', pt: 'Não há mais resultados nesta página. Mostrar a primeira página.',
  },
  '{count} service': { es: '{count} servicio', fr: '{count} service', zh: '{count} 项服务', de: '{count} Angebot', it: '{count} servizio', pt: '{count} serviço' },
  '{count} services': { es: '{count} servicios', fr: '{count} services', zh: '{count} 项服务', de: '{count} Angebote', it: '{count} servizi', pt: '{count} serviços' },
  '{count} shop item': { es: '{count} artículo de la tienda', fr: '{count} article de la boutique', zh: '{count} 件商品', de: '{count} Artikel im Laden', it: '{count} articolo del negozio', pt: '{count} item da loja' },
  '{count} shop items': { es: '{count} artículos de la tienda', fr: '{count} articles de la boutique', zh: '{count} 件商品', de: '{count} Artikel im Laden', it: '{count} articoli del negozio', pt: '{count} itens da loja' },
  'Nothing found yet': { es: 'Aún no se ha encontrado nada', fr: 'Aucun résultat pour le moment', zh: '暂未找到结果', de: 'Noch nichts gefunden', it: 'Ancora nessun risultato', pt: 'Nenhum resultado até agora' },
  'No results found': { es: 'No se encontraron resultados', fr: 'Aucun résultat trouvé', zh: '未找到结果', de: 'Keine Ergebnisse gefunden', it: 'Nessun risultato trovato', pt: 'Nenhum resultado encontrado' },
  'Near {place}': { es: 'Cerca de {place}', fr: 'Près de {place}', zh: '{place}附近', de: 'In der Nähe von {place}', it: 'Vicino a {place}', pt: 'Perto de {place}' },
  'Near you': { es: 'Cerca de ti', fr: 'Près de vous', zh: '你附近的地点', de: 'In deiner Nähe', it: 'Vicino a te', pt: 'Perto de você' },
  'you': { es: 'ti', fr: 'vous', zh: '你', de: 'dich', it: 'te', pt: 'você' },
  'Broader options': { es: 'Otras opciones', fr: 'Autres possibilités', zh: '更多选择', de: 'Weitere Möglichkeiten', it: 'Altre opzioni', pt: 'Outras opções' },
  'Only {count} place within {km} km of {place} matches this search. Broader options are below.': {
    es: 'Solo {count} lugar en un radio de {km} km de {place} coincide con esta búsqueda. Hay más opciones abajo.', fr: 'Seulement {count} lieu dans un rayon de {km} km de {place} correspond à cette recherche. D’autres options suivent.', zh: '距{place} {km} 公里以内仅有 {count} 个地点符合搜索条件。更多选择见下方。',
    de: 'Nur {count} Ort im Umkreis von {km} km um {place} passt zu dieser Suche. Weitere Möglichkeiten findest du unten.', it: 'Solo {count} luogo entro {km} km da {place} corrisponde alla ricerca. Altre opzioni qui sotto.', pt: 'Apenas {count} local a até {km} km de {place} corresponde à pesquisa. Veja outras opções abaixo.',
  },
  'Only {count} places within {km} km of {place} match this search. Broader options are below.': {
    es: 'Solo {count} lugares en un radio de {km} km de {place} coinciden con esta búsqueda. Hay más opciones abajo.', fr: 'Seulement {count} lieux dans un rayon de {km} km de {place} correspondent à cette recherche. D’autres options suivent.', zh: '距{place} {km} 公里以内仅有 {count} 个地点符合搜索条件。更多选择见下方。',
    de: 'Nur {count} Orte im Umkreis von {km} km um {place} passen zu dieser Suche. Weitere Möglichkeiten findest du unten.', it: 'Solo {count} luoghi entro {km} km da {place} corrispondono alla ricerca. Altre opzioni qui sotto.', pt: 'Apenas {count} locais a até {km} km de {place} correspondem à pesquisa. Veja outras opções abaixo.',
  },
  'Nothing within {km} km of {place} matches this search': {
    es: 'No hay coincidencias en un radio de {km} km de {place}', fr: 'Aucun résultat dans un rayon de {km} km de {place}', zh: '距{place} {km} 公里以内没有符合搜索条件的结果',
    de: 'Keine Treffer im Umkreis von {km} km um {place}', it: 'Nessun risultato entro {km} km da {place}', pt: 'Nenhum resultado em um raio de {km} km de {place}',
  },
  'These options are farther away or have no confirmed distance. Check where they provide services.': {
    es: 'Estas opciones están más lejos o no tienen una distancia confirmada. Consulta dónde prestan servicios.', fr: 'Ces options sont plus loin ou leur distance n’est pas confirmée. Vérifiez où les services sont offerts.', zh: '这些选项距离较远或距离尚未确认。请核实服务地点。',
    de: 'Diese Angebote sind weiter entfernt oder die Entfernung ist unbekannt. Prüfe, wo sie verfügbar sind.', it: 'Queste opzioni sono più lontane o la distanza non è confermata. Controlla dove offrono i servizi.', pt: 'Essas opções ficam mais longe ou a distância não foi confirmada. Confira onde prestam os serviços.',
  },
  'Change location': { es: 'Cambiar ubicación', fr: 'Modifier le lieu', zh: '更改地点', de: 'Standort ändern', it: 'Cambia posizione', pt: 'Alterar localização' },
  'Set your location to see places near you first. It is private and optional.': {
    es: 'Indica tu ubicación para ver primero los lugares cercanos. Es privada y opcional.', fr: 'Indiquez votre emplacement pour voir les lieux proches en premier. Cette information est privée et facultative.', zh: '设置地点可优先查看附近的场所。此信息保密，可不填写。',
    de: 'Gib deinen Standort an, um Orte in der Nähe zuerst zu sehen. Die Angabe ist privat und freiwillig.', it: 'Imposta la posizione per vedere prima i luoghi vicini. Il dato è privato e facoltativo.', pt: 'Defina sua localização para ver primeiro os locais próximos. Ela é privada e opcional.',
  },
  'Set location': { es: 'Indicar ubicación', fr: 'Définir le lieu', zh: '设置地点', de: 'Standort festlegen', it: 'Imposta posizione', pt: 'Definir localização' },
  'Connection Error': { es: 'Error de conexión', fr: 'Erreur de connexion', zh: '连接错误', de: 'Verbindungsfehler', it: 'Errore di connessione', pt: 'Erro de conexão' },
  'Error Loading Results': { es: 'Error al cargar los resultados', fr: 'Erreur de chargement des résultats', zh: '加载结果时出错', de: 'Fehler beim Laden der Ergebnisse', it: 'Errore nel caricamento dei risultati', pt: 'Erro ao carregar resultados' },
  'Could not check matching listings. Please try again.': {
    es: 'No se pudieron comprobar las coincidencias. Inténtalo de nuevo.', fr: 'Impossible de vérifier les résultats correspondants. Veuillez réessayer.', zh: '无法检查匹配的条目，请重试。',
    de: 'Passende Einträge konnten nicht geprüft werden. Bitte versuche es erneut.', it: 'Impossibile verificare le voci corrispondenti. Riprova.', pt: 'Não foi possível verificar os resultados correspondentes. Tente novamente.',
  },
  'Too many listings match to check them all. Name a town, or choose a kind of place.': {
    es: 'Hay demasiados resultados para revisarlos todos. Indica una ciudad o elige un tipo de lugar.', fr: 'Trop de résultats correspondent pour tous les vérifier. Indiquez une ville ou choisissez un type de lieu.', zh: '匹配的条目太多，无法逐一核对。请输入城市名，或选择一种场所类型。',
    de: 'Zu viele Einträge passen, um alle zu prüfen. Nenne eine Stadt oder wähle eine Art von Ort.', it: 'Ci sono troppi risultati per controllarli tutti. Indica una città o scegli un tipo di luogo.', pt: 'Há resultados demais para verificar todos. Indique uma cidade ou escolha um tipo de lugar.',
  },
  'We cannot measure distance for this place. Remove the distance filter to check listings there.': {
    es: 'No podemos calcular la distancia para este lugar. Quita el filtro de distancia para ver los resultados allí.', fr: 'Impossible de mesurer la distance pour ce lieu. Retirez le filtre de distance pour y chercher des résultats.', zh: '无法计算这个地点的距离。请移除距离筛选条件，查看当地的条目。',
    de: 'Für diesen Ort ist keine Entfernungsmessung möglich. Entferne den Entfernungsfilter, um Einträge dort zu prüfen.', it: 'Non possiamo misurare la distanza per questo luogo. Rimuovi il filtro della distanza per vedere i risultati della zona.', pt: 'Não podemos medir a distância para esse lugar. Remova o filtro de distância para verificar os resultados de lá.',
  },
  'Remove the distance filter or set a starting location to check distances.': {
    es: 'Quita el filtro de distancia o define un punto de partida para calcular las distancias.', fr: 'Retirez le filtre de distance ou indiquez un point de départ pour vérifier les distances.', zh: '请移除距离筛选条件或设置起点以查看距离。',
    de: 'Entferne den Entfernungsfilter oder gib einen Ausgangspunkt für die Entfernungsberechnung an.', it: 'Rimuovi il filtro della distanza o imposta un punto di partenza per verificare le distanze.', pt: 'Remova o filtro de distância ou defina um ponto de partida para verificar as distâncias.',
  },
  'No resources found': { es: 'No se encontraron recursos', fr: 'Aucune ressource trouvée', zh: '未找到资源', de: 'Keine Ressourcen gefunden', it: 'Nessuna risorsa trovata', pt: 'Nenhum recurso encontrado' },
  'Browse Categories': { es: 'Explorar categorías', fr: 'Parcourir les catégories', zh: '浏览类别', de: 'Kategorien durchsuchen', it: 'Sfoglia le categorie', pt: 'Explorar categorias' },
  'Try adjusting your search filters or browse by category.': {
    es: 'Prueba a ajustar los filtros o a explorar por categoría.', fr: 'Essayez de modifier les filtres ou de parcourir les catégories.', zh: '请尝试调整搜索筛选条件或按类别浏览。',
    de: 'Ändere die Suchfilter oder durchsuche die Kategorien.', it: 'Prova a modificare i filtri o a sfogliare le categorie.', pt: 'Tente ajustar os filtros ou navegar por categoria.',
  },
  'No approved listing matched here. Our coverage varies by country. This does not mean no service exists.': {
    es: 'No hay resultados aprobados para este lugar. Nuestra cobertura varía según el país. Esto no significa que no haya servicios.', fr: 'Aucune fiche approuvée ne correspond ici. Notre couverture varie selon le pays. Cela ne signifie pas qu’aucun service n’existe.', zh: '此处没有匹配的已审核条目。我们的覆盖范围因国家而异。这并不表示当地没有服务。',
    de: 'Hier passt kein freigegebener Eintrag. Unsere Abdeckung ist je nach Land unterschiedlich. Das heißt nicht, dass es kein Angebot gibt.', it: 'Nessuna voce approvata corrisponde qui. La copertura varia da paese a paese. Non significa che non esistano servizi.', pt: 'Nenhum resultado aprovado corresponde à busca neste local. A cobertura varia por país. Isso não significa que não existam serviços.',
  },
  // The nearest matches, and what to do when few or none fit.
  'In {place}': { es: 'En {place}', fr: 'À {place}', zh: '{place}', de: 'In {place}', it: 'A {place}', pt: 'Em {place}' },
  'Across the province or Canada': { es: 'En toda la provincia o en Canadá', fr: 'Dans toute la province ou au Canada', zh: '全省或全加拿大', de: 'In der ganzen Provinz oder in Kanada', it: 'In tutta la provincia o in Canada', pt: 'Em toda a província ou no Canadá' },
  'Closest matches': { es: 'Lo más parecido', fr: 'Les plus proches de votre demande', zh: '最接近的结果', de: 'Passt am ehesten', it: 'I più vicini alla tua richiesta', pt: 'O mais próximo do que você pediu' },
  'These have most of what you asked for. Ask about the rest before you book.': { es: 'Cumplen casi todo lo que pides. Pregunta por lo demás antes de reservar.', fr: 'Ils répondent à presque tout ce que vous cherchez. Demandez le reste avant de réserver.', zh: '这些符合你的大部分需求。预约前请先询问其余部分。', de: 'Diese Angebote erfüllen das meiste davon. Frag vor der Buchung nach dem Rest.', it: 'Hanno quasi tutto quello che cerchi. Chiedi il resto prima di prenotare.', pt: 'Eles têm quase tudo o que você pediu. Pergunte sobre o resto antes de marcar.' },
  'Doesn’t mention: {needs}': { es: 'No menciona: {needs}', fr: 'Ne mentionne pas : {needs}', zh: '未提及：{needs}', de: 'Nicht erwähnt: {needs}', it: 'Non menziona: {needs}', pt: 'Não menciona: {needs}' },
  'Listings are in English, so we searched for “{words}”.': { es: 'Las fichas están en inglés, así que buscamos «{words}».', fr: 'Les fiches sont en anglais, alors nous avons cherché « {words} ».', zh: '条目是用英文写的，所以我们搜索了“{words}”。', de: 'Die Einträge sind auf Englisch, deshalb haben wir nach „{words}“ gesucht.', it: 'Le schede sono in inglese, quindi abbiamo cercato “{words}”.', pt: 'As fichas estão em inglês, por isso buscamos “{words}”.' },
  'We don’t know a place called “{place}”. If it is one, add its province or country.': { es: 'No conocemos ningún lugar llamado «{place}». Si lo es, añade su provincia o país.', fr: 'Nous ne connaissons aucun lieu appelé « {place} ». Si c’en est un, ajoutez sa province ou son pays.', zh: '我们不知道名为“{place}”的地方。如果它是地名，请加上省份或国家。', de: 'Wir kennen keinen Ort namens „{place}“. Falls es einer ist, gib auch die Provinz oder das Land an.', it: 'Non conosciamo nessun luogo chiamato “{place}”. Se lo è, aggiungi la provincia o il paese.', pt: 'Não conhecemos nenhum lugar chamado “{place}”. Se for um lugar, acrescente a província ou o país.' },
  'These listings mention “{place}”. If it is a place, add its province or country to search there.': { es: 'Estas fichas mencionan «{place}». Si es un lugar, añade su provincia o país para buscar allí.', fr: 'Ces fiches mentionnent « {place} ». Si c’est un lieu, ajoutez sa province ou son pays pour chercher là-bas.', zh: '这些条目提到了“{place}”。如果它是地名，请加上省份或国家，以便在那里查找。', de: 'Diese Einträge erwähnen „{place}“. Falls das ein Ort ist, gib auch die Provinz oder das Land an, um dort zu suchen.', it: 'Queste schede menzionano “{place}”. Se è un luogo, aggiungi la provincia o il paese per cercare lì.', pt: 'Estas fichas mencionam “{place}”. Se for um lugar, acrescente a província ou o país para buscar lá.' },
  'We didn’t check: {words}': { es: 'No hemos comprobado: {words}', fr: 'Nous n’avons pas vérifié : {words}', zh: '我们没有核对：{words}', de: 'Nicht geprüft: {words}', it: 'Non abbiamo verificato: {words}', pt: 'Não verificamos: {words}' },
  'We can’t tell which of these are free. Remove “Free” to see them all.': { es: 'No sabemos cuáles son gratuitos. Quita «Gratis» para verlos todos.', fr: 'Nous ne savons pas lesquels sont gratuits. Retirez « Gratuit » pour tous les voir.', zh: '我们无法确定哪些是免费的。取消“免费”即可查看全部。', de: 'Wir wissen nicht, welche davon kostenlos sind. Entferne „Kostenlos“, um alle zu sehen.', it: 'Non sappiamo quali siano gratuiti. Togli “Gratis” per vederli tutti.', pt: 'Não sabemos quais são gratuitos. Remova “Grátis” para ver todos.' },
  'What you can do next': { es: 'Qué puedes hacer ahora', fr: 'Ce que vous pouvez faire maintenant', zh: '接下来可以做什么', de: 'Was du als Nächstes tun kannst', it: 'Cosa puoi fare adesso', pt: 'O que você pode fazer agora' },
  'Send this to one place': { es: 'Envía esto a un solo lugar', fr: 'Envoyez ceci à un seul endroit', zh: '把这段话发给其中一个机构', de: 'Schick das an eine Stelle', it: 'Invia questo a un solo posto', pt: 'Envie isto a um lugar' },
  'Copy message': { es: 'Copiar mensaje', fr: 'Copier le message', zh: '复制消息', de: 'Nachricht kopieren', it: 'Copia il messaggio', pt: 'Copiar mensagem' },
  'Copied': { es: 'Copiado', fr: 'Copié', zh: '已复制', de: 'Kopiert', it: 'Copiato', pt: 'Copiado' },
  'These are other websites. We don’t run them, so check each listing with the provider.': { es: 'Son otros sitios web. No los gestionamos, así que confirma cada dato con el servicio.', fr: 'Ce sont d’autres sites. Nous ne les gérons pas : vérifiez chaque fiche auprès du service.', zh: '这些是其他网站，并非由我们运营，请向服务机构核实信息。', de: 'Das sind andere Websites. Wir betreiben sie nicht, also prüfe die Angaben beim Anbieter.', it: 'Sono altri siti. Non li gestiamo noi, quindi verifica ogni scheda con il servizio.', pt: 'São outros sites. Não somos nós que os administramos, então confirme cada item com o serviço.' },
  'Other places to look': { es: 'Otros lugares donde buscar', fr: 'Où chercher ailleurs', zh: '其他可以查找的地方', de: 'Wo du sonst suchen kannst', it: 'Altri posti in cui cercare', pt: 'Outros lugares para procurar' },
  'Meet people online': { es: 'Conoce gente en línea', fr: 'Rencontrer des gens en ligne', zh: '在线结识他人', de: 'Online Menschen treffen', it: 'Incontra persone online', pt: 'Conheça pessoas online' },
  'Need to talk to someone now?': { es: '¿Necesitas hablar con alguien ahora?', fr: 'Besoin de parler à quelqu’un maintenant ?', zh: '现在需要找人聊聊吗？', de: 'Möchtest du jetzt mit jemandem sprechen?', it: 'Hai bisogno di parlare con qualcuno adesso?', pt: 'Precisa falar com alguém agora?' },
  '(opens in a new tab)': { es: '(se abre en una pestaña nueva)', fr: '(s’ouvre dans un nouvel onglet)', zh: '（在新标签页中打开）', de: '(öffnet in einem neuen Tab)', it: '(si apre in una nuova scheda)', pt: '(abre em uma nova aba)' },
  'No listing matched all of these needs and filters. Try another term or remove a filter.': {
    es: 'Ningún resultado cumple todas estas necesidades y filtros. Prueba otro término o quita un filtro.', fr: 'Aucune fiche ne correspond à tous ces besoins et filtres. Essayez un autre terme ou retirez un filtre.', zh: '没有条目同时符合这些需求和筛选条件。请尝试其他搜索词或移除一个筛选条件。',
    de: 'Kein Eintrag erfüllt alle Bedürfnisse und Filter. Versuche einen anderen Suchbegriff oder entferne einen Filter.', it: 'Nessuna voce soddisfa tutte le esigenze e i filtri. Prova un altro termine o rimuovi un filtro.', pt: 'Nenhum resultado atendeu a todas essas necessidades e filtros. Tente outro termo ou remova um filtro.',
  },
  'For school support, ask accessibility services what you can start before paying for documentation.': {
    es: 'Para el apoyo escolar, pregunta al servicio de accesibilidad qué trámites puedes iniciar antes de pagar por la documentación.', fr: 'Pour le soutien scolaire, demandez aux services d’accessibilité quelles démarches commencer avant de payer des documents.', zh: '如需学校支持，请先咨询无障碍服务部门，在付费办理证明前可以开始哪些步骤。',
    de: 'Frag für schulische Unterstützung die Beratungsstelle für Barrierefreiheit, was du vor der Bezahlung von Nachweisen tun kannst.', it: 'Per il sostegno scolastico, chiedi ai servizi di accessibilità quali pratiche avviare prima di pagare per la documentazione.', pt: 'Para apoio escolar, pergunte aos serviços de acessibilidade o que pode iniciar antes de pagar pela documentação.',
  },
  'Only services with a short wait on record match this filter. Try removing “Short wait”.': {
    es: 'Solo coinciden los servicios con una espera corta registrada. Prueba a quitar «Espera corta».', fr: 'Seuls les services dont l’attente indiquée est courte correspondent. Essayez de retirer « Attente courte ».', zh: '此筛选仅匹配等候时间记录较短的服务。请尝试移除“等候时间短”。',
    de: 'Nur Angebote mit vermerkter kurzer Wartezeit passen. Versuche, „Kurze Wartezeit“ zu entfernen.', it: 'Solo i servizi con un’attesa breve registrata soddisfano il filtro. Prova a rimuovere “Attesa breve”.', pt: 'Só aparecem serviços com espera curta registrada. Tente remover “Espera curta”.',
  },
  'Some filters depend on ratings or saves. Try removing one to see more options.': {
    es: 'Algunos filtros dependen de valoraciones o recursos guardados. Prueba a quitar uno para ver más opciones.', fr: 'Certains filtres dépendent des notes ou des favoris. Essayez d’en retirer un pour voir plus d’options.', zh: '某些筛选条件取决于评分或收藏。尝试移除一个条件以查看更多选项。',
    de: 'Einige Filter hängen von Bewertungen oder gespeicherten Einträgen ab. Entferne einen für mehr Ergebnisse.', it: 'Alcuni filtri dipendono da valutazioni o salvataggi. Prova a rimuoverne uno per vedere più opzioni.', pt: 'Alguns filtros dependem de avaliações ou itens salvos. Tente remover um para ver mais opções.',
  },
  'At Toronto Metropolitan University in Ontario?': {
    es: '¿Estudias en Toronto Metropolitan University, en Ontario?', fr: 'Vous étudiez à Toronto Metropolitan University, en Ontario ?', zh: '你在安大略省的 Toronto Metropolitan University 就读吗？',
    de: 'Studierst du an der Toronto Metropolitan University in Ontario?', it: 'Studi alla Toronto Metropolitan University in Ontario?', pt: 'Você estuda na Toronto Metropolitan University, em Ontário?',
  },
  'Draft an accommodations inquiry in Hurtle (new tab)': {
    es: 'Redactar una consulta sobre adaptaciones en Hurtle (nueva pestaña)', fr: 'Rédiger une demande de renseignements sur les mesures d’adaptation dans Hurtle (nouvel onglet)', zh: '在 Hurtle 中起草有关便利措施的咨询信（新标签页）',
    de: 'In Hurtle eine Anfrage zu Nachteilsausgleichen entwerfen (neuer Tab)', it: 'Prepara una richiesta di informazioni sugli adattamenti in Hurtle (nuova scheda)', pt: 'Escrever uma consulta sobre adaptações no Hurtle (nova aba)',
  },
  'This is a guide, not a matching listing.': { es: 'Es una guía, no un resultado de la búsqueda.', fr: 'Il s’agit d’un guide, pas d’un résultat de recherche.', zh: '这是一份指南，并非匹配的条目。', de: 'Dies ist ein Leitfaden, kein Suchtreffer.', it: 'È una guida, non un risultato di ricerca.', pt: 'Este é um guia, não um resultado da pesquisa.' },

  // The two home search forms, their headings and shortcuts.
  'Welcome,': { es: 'Hola,', fr: 'Bonjour,', zh: '欢迎，', de: 'Willkommen,', it: 'Ciao,', pt: 'Olá,' },
  'Browse resource lists': { es: 'Explorar listas de recursos', fr: 'Parcourir les listes de ressources', zh: '浏览资源列表', de: 'Angebotslisten durchsuchen', it: 'Esplora gli elenchi di risorse', pt: 'Explorar listas de recursos' },
  'Resource list': { es: 'Lista de recursos', fr: 'Liste de ressources', zh: '资源列表', de: 'Angebotsliste', it: 'Elenco di risorse', pt: 'Lista de recursos' },
  'More resource lists': { es: 'Más listas de recursos', fr: 'Autres listes de ressources', zh: '更多资源列表', de: 'Weitere Angebotslisten', it: 'Altri elenchi di risorse', pt: 'Mais listas de recursos' },
  'More lists': { es: 'Más listas', fr: 'Autres listes', zh: '更多列表', de: 'Weitere Listen', it: 'Altri elenchi', pt: 'Mais listas' },
  'Previous section': { es: 'Sección anterior', fr: 'Section précédente', zh: '上一部分', de: 'Vorheriger Abschnitt', it: 'Sezione precedente', pt: 'Seção anterior' },
  'Next section': { es: 'Sección siguiente', fr: 'Section suivante', zh: '下一部分', de: 'Nächster Abschnitt', it: 'Sezione successiva', pt: 'Próxima seção' },
  'Browse': { es: 'Explorar', fr: 'Parcourir', zh: '浏览', de: 'Stöbern', it: 'Esplora', pt: 'Explorar' },
  'Browse by filter': { es: 'Explorar por filtro', fr: 'Parcourir par filtre', zh: '按筛选条件浏览', de: 'Nach Filtern durchsuchen', it: 'Esplora per filtro', pt: 'Explorar por filtro' },
  'Browse filters': { es: 'Explorar filtros', fr: 'Parcourir les filtres', zh: '浏览筛选条件', de: 'Filter durchsuchen', it: 'Esplora filtri', pt: 'Explorar filtros' },
  'Category': { es: 'Categoría', fr: 'Catégorie', zh: '类别', de: 'Kategorie', it: 'Categoria', pt: 'Categoria' },
  'Norms': { es: 'Circunstancias', fr: 'Situations', zh: '个人情况', de: 'Lebensumstände', it: 'Circostanze', pt: 'Circunstâncias' },
  'Life area': { es: 'Área de vida', fr: 'Domaine de vie', zh: '生活领域', de: 'Lebensbereich', it: 'Ambito di vita', pt: 'Área da vida' },
  'Therapists': { es: 'Terapeutas', fr: 'Thérapeutes', zh: '治疗师', de: 'Therapiefachkräfte', it: 'Terapeuti', pt: 'Terapeutas' },
  'Schools': { es: 'Escuelas', fr: 'Écoles', zh: '学校', de: 'Schulen', it: 'Scuole', pt: 'Escolas' },
  'Doctors': { es: 'Médicos', fr: 'Médecins', zh: '医生', de: 'Ärztinnen und Ärzte', it: 'Medici', pt: 'Médicos' },
  'Parks': { es: 'Parques', fr: 'Parcs', zh: '公园', de: 'Parks', it: 'Parchi', pt: 'Parques' },
  'Apps': { es: 'Aplicaciones', fr: 'Applications', zh: '应用', de: 'Apps', it: 'App', pt: 'Aplicativos' },
  'Books': { es: 'Libros', fr: 'Livres', zh: '书籍', de: 'Bücher', it: 'Libri', pt: 'Livros' },
  'Autism': { es: 'Autismo', fr: 'Autisme', zh: '自闭症', de: 'Autismus', it: 'Autismo', pt: 'Autismo' },
  'ADHD': { es: 'TDAH', fr: 'TDAH', zh: '注意缺陷多动障碍', de: 'ADHS', it: 'ADHD', pt: 'TDAH' },
  'Specific Learning Disabilities': { es: 'Dificultades específicas del aprendizaje', fr: 'Troubles spécifiques des apprentissages', zh: '特定学习障碍', de: 'Spezifische Lernstörungen', it: 'Disturbi specifici dell’apprendimento', pt: 'Dificuldades específicas de aprendizagem' },
  'Dyslexia': { es: 'Dislexia', fr: 'Dyslexie', zh: '阅读障碍', de: 'Legasthenie', it: 'Dislessia', pt: 'Dislexia' },
  'Motor & Vocal Differences': { es: 'Diferencias motoras y vocales', fr: 'Différences motrices et vocales', zh: '运动和发声差异', de: 'Motorische und stimmliche Unterschiede', it: 'Differenze motorie e vocali', pt: 'Diferenças motoras e vocais' },
  'Tourette': { es: 'Síndrome de Tourette', fr: 'Syndrome de Gilles de la Tourette', zh: '图雷特综合征', de: 'Tourette-Syndrom', it: 'Sindrome di Tourette', pt: 'Síndrome de Tourette' },
  'Black neurodivergent students': { es: 'Estudiantes negros neurodivergentes', fr: 'Élèves et étudiants noirs neurodivergents', zh: '神经多样性黑人学生', de: 'Schwarze neurodivergente Studierende', it: 'Studenti neri neurodivergenti', pt: 'Estudantes negros neurodivergentes' },
  'ADHD + cost support': { es: 'TDAH y ayuda económica', fr: 'TDAH et aide financière', zh: '注意缺陷多动障碍和费用援助', de: 'ADHS und finanzielle Hilfe', it: 'ADHD e aiuto con i costi', pt: 'TDAH e ajuda financeira' },
  'Students + language access': { es: 'Estudiantes y apoyo lingüístico', fr: 'Études et soutien linguistique', zh: '学生和语言支持', de: 'Studierende und Sprachzugang', it: 'Studenti e supporto linguistico', pt: 'Estudantes e apoio linguístico' },
  'AuDHD (Autism + ADHD)': { es: 'AuDHD (autismo y TDAH)', fr: 'AuDHD (autisme et TDAH)', zh: 'AuDHD（自闭症和注意缺陷多动障碍）', de: 'AuDHD (Autismus und ADHS)', it: 'AuDHD (autismo e ADHD)', pt: 'AuDHD (autismo e TDAH)' },
  'Functioning in society': { es: 'Participación social', fr: 'Vie en société', zh: '社会生活', de: 'Gesellschaftliche Teilhabe', it: 'Vita sociale', pt: 'Vida em sociedade' },
  'Future planning (wills, trusts, guardianship)': { es: 'Planificar el futuro (testamentos, fideicomisos, tutela)', fr: 'Préparer l’avenir (testaments, fiducies, tutelle)', zh: '未来规划（遗嘱、信托、监护）', de: 'Vorsorge (Testamente, Treuhand, Vormundschaft)', it: 'Pianificare il futuro (testamenti, trust, tutela)', pt: 'Planejar o futuro (testamentos, fundos fiduciários, tutela)' },
  'Adulting': { es: 'Vida adulta', fr: 'Vie adulte', zh: '成年生活', de: 'Erwachsenenalltag', it: 'Vita adulta', pt: 'Vida adulta' },
  'Parenting': { es: 'Crianza', fr: 'Parentalité', zh: '育儿', de: 'Elternschaft', it: 'Genitorialità', pt: 'Parentalidade' },
  'What support': { es: '¿Qué apoyo', fr: 'De quel soutien', zh: '你需要', de: 'Welche Unterstützung', it: 'Di quale sostegno', pt: 'De que apoio' },
  'do you need?': { es: 'necesitas?', fr: 'avez-vous besoin ?', zh: '什么支持？', de: 'brauchst du?', it: 'hai bisogno?', pt: 'você precisa?' },
  'Find services and tools nearby or online. Compare costs and reviews.': {
    es: 'Encuentra servicios y herramientas cerca de ti o en línea. Compara costes y opiniones.', fr: 'Trouvez des services et des outils à proximité ou en ligne. Comparez les coûts et les avis.', zh: '查找附近或线上的服务和工具，比较费用和评价。',
    de: 'Finde Angebote und Hilfsmittel in der Nähe oder online. Vergleiche Kosten und Bewertungen.', it: 'Trova servizi e strumenti nelle vicinanze o online. Confronta costi e recensioni.', pt: 'Encontre serviços e ferramentas por perto ou online. Compare custos e avaliações.',
  },
  'Search for places and services': { es: 'Buscar lugares y servicios', fr: 'Rechercher des lieux et des services', zh: '搜索场所和服务', de: 'Orte und Angebote suchen', it: 'Cerca luoghi e servizi', pt: 'Pesquisar locais e serviços' },
  'Job coaching near me': { es: 'Orientación laboral cerca de mí', fr: 'Accompagnement professionnel à proximité', zh: '附近的就业指导', de: 'Berufsberatung in meiner Nähe', it: 'Orientamento al lavoro vicino a me', pt: 'Orientação profissional perto de mim' },
  'Cost and availability': { es: 'Coste y disponibilidad', fr: 'Coût et disponibilité', zh: '费用和可用性', de: 'Kosten und Verfügbarkeit', it: 'Costo e disponibilità', pt: 'Custo e disponibilidade' },
  'Free services': { es: 'Servicios gratuitos', fr: 'Services gratuits', zh: '免费服务', de: 'Kostenlose Angebote', it: 'Servizi gratuiti', pt: 'Serviços gratuitos' },
  'Funding': { es: 'Financiación', fr: 'Financement', zh: '资助', de: 'Finanzierung', it: 'Finanziamenti', pt: 'Financiamento' },
  'Short waits': { es: 'Esperas cortas', fr: 'Attentes courtes', zh: '等候时间短', de: 'Kurze Wartezeiten', it: 'Attese brevi', pt: 'Esperas curtas' },
  'Places to start': { es: 'Por dónde empezar', fr: 'Par où commencer', zh: '从这里开始', de: 'Einstiegsmöglichkeiten', it: 'Da dove iniziare', pt: 'Por onde começar' },
  'Students': { es: 'Estudiantes', fr: 'Étudiants', zh: '学生', de: 'Studierende', it: 'Studenti', pt: 'Estudantes' },
  'Near campus': { es: 'Cerca del campus', fr: 'Près du campus', zh: '校园附近', de: 'In Campusnähe', it: 'Vicino al campus', pt: 'Perto do campus' },
  'Schools & boards': { es: 'Escuelas y consejos escolares', fr: 'Écoles et conseils scolaires', zh: '学校和教育局', de: 'Schulen und Schulbehörden', it: 'Scuole e consigli scolastici', pt: 'Escolas e conselhos escolares' },
  'Learning support': { es: 'Apoyo al aprendizaje', fr: 'Aide à l’apprentissage', zh: '学习支持', de: 'Lernförderung', it: 'Sostegno all’apprendimento', pt: 'Apoio à aprendizagem' },
  'Workplaces': { es: 'Lugares de trabajo', fr: 'Milieux de travail', zh: '工作场所', de: 'Arbeitsplätze', it: 'Luoghi di lavoro', pt: 'Locais de trabalho' },
  'Jobs and training': { es: 'Empleo y formación', fr: 'Emplois et formation', zh: '工作与培训', de: 'Arbeit und Ausbildung', it: 'Lavoro e formazione', pt: 'Emprego e formação' },
  'Families': { es: 'Familias', fr: 'Familles', zh: '家庭', de: 'Familien', it: 'Famiglie', pt: 'Famílias' },
  'Parent support': { es: 'Apoyo para familias', fr: 'Soutien aux parents', zh: '家长支持', de: 'Hilfe für Eltern', it: 'Sostegno ai genitori', pt: 'Apoio aos pais' },
  'You’re seeing all of ResourceHub.': { es: 'Estás viendo todo ResourceHub.', fr: 'Vous voyez tout ResourceHub.', zh: '你正在查看 ResourceHub 的全部内容。', de: 'Du siehst ganz ResourceHub.', it: 'Stai vedendo tutto ResourceHub.', pt: 'Você está vendo todo o ResourceHub.' },
  'Back to the parent view': { es: 'Volver a la vista para familias', fr: 'Retour à la vue parents', zh: '返回家长视图', de: 'Zurück zur Elternansicht', it: 'Torna alla vista genitori', pt: 'Voltar à visão dos pais' },
  'Find help for your family': { es: 'Encuentra ayuda para tu familia', fr: 'Trouvez de l’aide pour votre famille', zh: '为家人寻找帮助', de: 'Hilfe für deine Familie finden', it: 'Trova aiuto per la tua famiglia', pt: 'Encontre ajuda para sua família' },
  'Search: say what you need': { es: 'Buscar: indica qué necesitas', fr: 'Recherche : dites ce dont vous avez besoin', zh: '搜索：说说你需要什么', de: 'Suche: Sag, was du brauchst', it: 'Ricerca: indica cosa ti serve', pt: 'Pesquisa: diga do que precisa' },
  'Quiet pool nearby': { es: 'Piscina tranquila cerca de mí', fr: 'Piscine calme à proximité', zh: '附近安静的游泳池', de: 'Ruhiges Schwimmbad in der Nähe', it: 'Piscina tranquilla nelle vicinanze', pt: 'Piscina tranquila por perto' },
  'Where would you like to start?': { es: '¿Por dónde quieres empezar?', fr: 'Par où souhaitez-vous commencer ?', zh: '你想从哪里开始？', de: 'Wo möchtest du anfangen?', it: 'Da dove vuoi iniziare?', pt: 'Por onde quer começar?' },
  'Assessment and diagnosis': { es: 'Evaluación y diagnóstico', fr: 'Évaluation et diagnostic', zh: '评估与诊断', de: 'Untersuchung und Diagnose', it: 'Valutazione e diagnosi', pt: 'Avaliação e diagnóstico' },
  'Places that can assess or diagnose': { es: 'Centros de evaluación o diagnóstico', fr: 'Services d’évaluation ou de diagnostic', zh: '提供评估或诊断的机构', de: 'Stellen für Untersuchungen oder Diagnosen', it: 'Centri di valutazione o diagnosi', pt: 'Locais de avaliação ou diagnóstico' },
  'School support': { es: 'Apoyo escolar', fr: 'Soutien scolaire', zh: '学校支持', de: 'Schulische Unterstützung', it: 'Sostegno scolastico', pt: 'Apoio escolar' },
  'Schools and help at school': { es: 'Escuelas y ayuda en la escuela', fr: 'Écoles et aide à l’école', zh: '学校和校内帮助', de: 'Schulen und Hilfen in der Schule', it: 'Scuole e aiuto a scuola', pt: 'Escolas e ajuda na escola' },
  'Therapists and doctors': { es: 'Terapeutas y médicos', fr: 'Thérapeutes et médecins', zh: '治疗师与医生', de: 'Therapie und ärztliche Betreuung', it: 'Terapeuti e medici', pt: 'Terapeutas e médicos' },
  'People who can help, near you': { es: 'Personas cercanas que pueden ayudarte', fr: 'Personnes qui peuvent vous aider près de chez vous', zh: '附近能帮助你的人', de: 'Menschen in der Nähe, die helfen können', it: 'Persone vicine che possono aiutarti', pt: 'Pessoas próximas que podem ajudar' },
  'Help paying for services': { es: 'Ayuda para pagar servicios', fr: 'Aide pour payer les services', zh: '服务费用补助', de: 'Hilfe bei den Kosten', it: 'Aiuto per pagare i servizi', pt: 'Ajuda para pagar serviços' },
  'Funding, and help applying for it': { es: 'Financiación y ayuda para solicitarla', fr: 'Financement et aide pour en faire la demande', zh: '资助和申请协助', de: 'Finanzierung und Hilfe beim Antrag', it: 'Finanziamenti e aiuto per richiederli', pt: 'Financiamento e ajuda para solicitá-lo' },
  'Groups, coaching and advice for you': { es: 'Grupos, orientación y consejos para ti', fr: 'Groupes, accompagnement et conseils pour vous', zh: '为你提供互助小组、辅导和建议', de: 'Gruppen, Begleitung und Beratung für dich', it: 'Gruppi, sostegno e consigli per te', pt: 'Grupos, orientação e conselhos para você' },
  'A break, with someone you can trust': { es: 'Un descanso con alguien de confianza', fr: 'Une pause avec une personne de confiance', zh: '由信任的人接手，让你休息一下', de: 'Eine Pause mit Hilfe einer Vertrauensperson', it: 'Una pausa con una persona di fiducia', pt: 'Uma pausa com alguém de confiança' },
  'More family support': { es: 'Más apoyo para la familia', fr: 'Autres aides aux familles', zh: '更多家庭支持', de: 'Weitere Familienhilfen', it: 'Altro sostegno per le famiglie', pt: 'Mais apoio à família' },
  'Activities': { es: 'Actividades', fr: 'Activités', zh: '活动', de: 'Aktivitäten', it: 'Attività', pt: 'Atividades' },
  'Guides and other parents': { es: 'Guías y otras familias', fr: 'Guides et autres parents', zh: '指南和其他家长', de: 'Ratgeber und andere Eltern', it: 'Guide e altri genitori', pt: 'Guias e outros pais' },
  'Starter kits': { es: 'Guías iniciales', fr: 'Guides de démarrage', zh: '入门指南', de: 'Einstiegshilfen', it: 'Guide introduttive', pt: 'Guias iniciais' },
  'Prepare questions anywhere or choose a local guide.': { es: 'Prepara preguntas en cualquier lugar o elige una guía local.', fr: 'Préparez vos questions où que vous soyez ou choisissez un guide local.', zh: '无论身在何处，都可以准备问题或选择当地指南。', de: 'Bereite überall Fragen vor oder wähle einen lokalen Leitfaden.', it: 'Prepara domande ovunque o scegli una guida locale.', pt: 'Prepare perguntas onde estiver ou escolha um guia local.' },
  'Visit Tidbits for community Q&A.': { es: 'Visita Tidbits para preguntas y respuestas de la comunidad.', fr: 'Consultez les questions et réponses de la communauté sur Tidbits.', zh: '到 Tidbits 参与社区问答。', de: 'Fragen und Antworten der Community findest du in Tidbits.', it: 'Visita Tidbits per le domande e risposte della comunità.', pt: 'Veja perguntas e respostas da comunidade no Tidbits.' },
  'Parent view · Switch back any time.': { es: 'Vista para familias · Vuelve cuando quieras.', fr: 'Vue parents · Revenez à tout moment.', zh: '家长视图 · 随时可以切换回来。', de: 'Elternansicht · Du kannst jederzeit zurückwechseln.', it: 'Vista genitori · Puoi tornare indietro quando vuoi.', pt: 'Visão dos pais · Volte quando quiser.' },
  'Shows everything in ResourceHub. You can come back to the parent view from the top bar.': {
    es: 'Muestra todo ResourceHub. Puedes volver a la vista para familias desde la barra superior.', fr: 'Affiche tout ResourceHub. La barre du haut permet de revenir à la vue parents.', zh: '显示 ResourceHub 的全部内容。你可从顶部栏返回家长视图。',
    de: 'Zeigt ganz ResourceHub. Über die obere Leiste kommst du zur Elternansicht zurück.', it: 'Mostra tutto ResourceHub. Puoi tornare alla vista genitori dalla barra in alto.', pt: 'Mostra todo o ResourceHub. Volte à visão dos pais pela barra superior.',
  },

  // Home collections
  'For you': { es: 'Para ti', fr: 'Pour vous', zh: '为你推荐', de: 'Für dich', it: 'Per te', pt: 'Para você' },
  'Recently added': { es: 'Añadidos recientemente', fr: 'Ajouts récents', zh: '最近添加', de: 'Neu hinzugefügt', it: 'Aggiunti di recente', pt: 'Adicionados recentemente' },
  'Lowest prices': { es: 'Precios más bajos', fr: 'Prix les plus bas', zh: '最低价格', de: 'Niedrigste Preise', it: 'Prezzi più bassi', pt: 'Preços mais baixos' },
  'Helpful reviews': { es: 'Opiniones útiles', fr: 'Avis utiles', zh: '有用的评价', de: 'Hilfreiche Bewertungen', it: 'Recensioni utili', pt: 'Avaliações úteis' },
  'Suggestions': { es: 'Sugerencias', fr: 'Suggestions', zh: '建议', de: 'Vorschläge', it: 'Suggerimenti', pt: 'Sugestões' },
  'Community ratings': { es: 'Valoraciones de la comunidad', fr: 'Notes de la communauté', zh: '社区评分', de: 'Bewertungen der Community', it: 'Valutazioni della comunità', pt: 'Avaliações da comunidade' },
  'Ratings by category': { es: 'Valoraciones por categoría', fr: 'Notes par catégorie', zh: '按类别评分', de: 'Bewertungen nach Kategorie', it: 'Valutazioni per categoria', pt: 'Avaliações por categoria' },
  'Community concerns': { es: 'Inquietudes de la comunidad', fr: 'Préoccupations de la communauté', zh: '社区关注的问题', de: 'Bedenken der Community', it: 'Dubbi della comunità', pt: 'Preocupações da comunidade' },
  'Community patterns': { es: 'Patrones de la comunidad', fr: 'Tendances de la communauté', zh: '社区趋势', de: 'Muster in der Community', it: 'Tendenze della comunità', pt: 'Padrões da comunidade' },
  'See all': { es: 'Ver todo', fr: 'Tout voir', zh: '查看全部', de: 'Alle anzeigen', it: 'Vedi tutto', pt: 'Ver tudo' },
  'Browse all services': { es: 'Explorar todos los servicios', fr: 'Parcourir tous les services', zh: '浏览所有服务', de: 'Alle Angebote durchsuchen', it: 'Sfoglia tutti i servizi', pt: 'Explorar todos os serviços' },
  'New places and services.': { es: 'Nuevos lugares y servicios.', fr: 'Nouveaux lieux et services.', zh: '新增的场所和服务。', de: 'Neue Orte und Angebote.', it: 'Nuovi luoghi e servizi.', pt: 'Novos locais e serviços.' },
  'Paid listings, lowest price first.': { es: 'Servicios de pago, del más barato al más caro.', fr: 'Offres payantes, du prix le plus bas au plus élevé.', zh: '收费条目，按价格从低到高排列。', de: 'Kostenpflichtige Einträge, günstigste zuerst.', it: 'Voci a pagamento, dal prezzo più basso.', pt: 'Itens pagos, do menor para o maior preço.' },
  'Reviews readers found helpful.': { es: 'Opiniones que los lectores consideraron útiles.', fr: 'Avis jugés utiles par les lecteurs.', zh: '读者认为有用的评价。', de: 'Bewertungen, die andere hilfreich fanden.', it: 'Recensioni che i lettori hanno trovato utili.', pt: 'Avaliações que os leitores acharam úteis.' },
  'Highest Ratings': { es: 'Mejores valoraciones', fr: 'Meilleures notes', zh: '最高评分', de: 'Beste Bewertungen', it: 'Valutazioni più alte', pt: 'Melhores avaliações' },
  'See all, highest rated first': { es: 'Ver todo, mejor valorados primero', fr: 'Tout voir, meilleures notes en premier', zh: '查看全部，评分最高的排在前面', de: 'Alle anzeigen, beste Bewertungen zuerst', it: 'Vedi tutto, valutazioni più alte per prime', pt: 'Ver tudo, melhores avaliações primeiro' },
  'Highest Ratings by Category': { es: 'Mejores valoraciones por categoría', fr: 'Meilleures notes par catégorie', zh: '各类别最高评分', de: 'Beste Bewertungen nach Kategorie', it: 'Valutazioni più alte per categoria', pt: 'Melhores avaliações por categoria' },
  'Resources to Avoid': { es: 'Recursos que conviene evitar', fr: 'Ressources à éviter', zh: '建议避开的资源', de: 'Ressourcen, die man meiden sollte', it: 'Risorse da evitare', pt: 'Recursos a evitar' },
  'Note:': { es: 'Nota:', fr: 'Remarque :', zh: '注意：', de: 'Hinweis:', it: 'Nota:', pt: 'Nota:' },
  'These resources have consistently low ratings (1-2 stars) from multiple users. Review the reasons below before engaging.': {
    es: 'Varias personas han dado valoraciones bajas (1 o 2 estrellas) de forma constante a estos recursos. Lee los motivos antes de usarlos.', fr: 'Plusieurs personnes ont systématiquement donné de faibles notes (1 ou 2 étoiles) à ces ressources. Consultez les raisons ci-dessous avant de les utiliser.', zh: '多名用户持续给这些资源较低的评分（1 至 2 星）。使用前请查看下方的原因。',
    de: 'Mehrere Personen haben diese Ressourcen durchweg niedrig bewertet (1 bis 2 Sterne). Lies vor der Nutzung die Gründe unten.', it: 'Più utenti hanno dato a queste risorse valutazioni costantemente basse (1 o 2 stelle). Prima di usarle, leggi i motivi qui sotto.', pt: 'Várias pessoas avaliaram esses recursos de forma consistentemente baixa (1 ou 2 estrelas). Leia os motivos abaixo antes de usá-los.',
  },
  'Reasons to Avoid:': { es: 'Motivos para evitarlos:', fr: 'Raisons de les éviter :', zh: '建议避开的原因：', de: 'Gründe dagegen:', it: 'Motivi per evitarle:', pt: 'Motivos para evitar:' },
  'In Your Location': { es: 'En tu zona', fr: 'Dans votre région', zh: '你所在的地区', de: 'In deiner Region', it: 'Nella tua zona', pt: 'Na sua região' },
  'See everything near you': { es: 'Ver todo lo que hay cerca', fr: 'Tout voir près de vous', zh: '查看附近全部内容', de: 'Alles in deiner Nähe anzeigen', it: 'Vedi tutto vicino a te', pt: 'Ver tudo perto de você' },
  'Clusters & Profiles': { es: 'Grupos y perfiles', fr: 'Groupes et profils', zh: '群组和档案', de: 'Gruppen und Profile', it: 'Gruppi e profili', pt: 'Grupos e perfis' },
  'Explore patterns': { es: 'Explorar patrones', fr: 'Explorer les tendances', zh: '探索趋势', de: 'Muster erkunden', it: 'Esplora le tendenze', pt: 'Explorar padrões' },
  'Places to explore': { es: 'Lugares por descubrir', fr: 'Lieux à découvrir', zh: '值得探索的地点', de: 'Orte zum Entdecken', it: 'Luoghi da scoprire', pt: 'Lugares para conhecer' },
  'Places matched to you': { es: 'Lugares para ti', fr: 'Lieux qui vous correspondent', zh: '适合你的地点', de: 'Orte, die zu dir passen', it: 'Luoghi adatti a te', pt: 'Locais que combinam com você' },
  'Add a topic to': { es: 'Añade un tema a', fr: 'Ajoutez un sujet à', zh: '请在', de: 'Ergänze ein Thema in', it: 'Aggiungi un argomento al', pt: 'Adicione um tema ao' },
  'your profile': { es: 'tu perfil', fr: 'votre profil', zh: '个人资料中', de: 'deinem Profil', it: 'tuo profilo', pt: 'seu perfil' },
  'to see places rated by people who share it.': {
    es: 'para ver lugares valorados por personas con el mismo interés.', fr: 'pour voir les lieux évalués par des personnes qui le partagent.', zh: '添加主题，查看关注相同主题的人的评价。',
    de: 'und sieh dir Orte an, die andere mit diesem Thema bewertet haben.', it: 'per vedere i luoghi valutati da chi condivide lo stesso interesse.', pt: 'para ver locais avaliados por pessoas que compartilham esse interesse.',
  },
  'Unable to load recommendations at this time. Please try again later.': {
    es: 'Ahora no se pueden cargar las recomendaciones. Inténtalo más tarde.', fr: 'Impossible de charger les recommandations pour le moment. Veuillez réessayer plus tard.', zh: '暂时无法加载推荐内容，请稍后再试。',
    de: 'Empfehlungen können gerade nicht geladen werden. Bitte versuche es später erneut.', it: 'Impossibile caricare i consigli al momento. Riprova più tardi.', pt: 'Não foi possível carregar as recomendações agora. Tente mais tarde.',
  },
  'No suggestions to show right now.': { es: 'No hay sugerencias por ahora.', fr: 'Aucune suggestion pour le moment.', zh: '暂无建议。', de: 'Zurzeit gibt es keine Vorschläge.', it: 'Nessun suggerimento al momento.', pt: 'Nenhuma sugestão no momento.' },
  'There aren’t enough reviews for this list yet.': { es: 'Aún no hay suficientes opiniones para esta lista.', fr: 'Pas encore assez d’avis pour cette liste.', zh: '评价还不足以生成此列表。', de: 'Für diese Liste gibt es noch zu wenige Bewertungen.', it: 'Non ci sono ancora abbastanza recensioni per questo elenco.', pt: 'Ainda não há avaliações suficientes para esta lista.' },
  'There aren’t enough reviews to compare categories yet.': { es: 'Aún no hay suficientes opiniones para comparar categorías.', fr: 'Pas encore assez d’avis pour comparer les catégories.', zh: '评价还不足以比较各个类别。', de: 'Zum Vergleich der Kategorien gibt es noch zu wenige Bewertungen.', it: 'Non ci sono ancora abbastanza recensioni per confrontare le categorie.', pt: 'Ainda não há avaliações suficientes para comparar categorias.' },
  'There are no listings to show here right now.': { es: 'No hay resultados que mostrar aquí por ahora.', fr: 'Aucune fiche à afficher ici pour le moment.', zh: '这里暂无条目。', de: 'Hier gibt es zurzeit keine Einträge.', it: 'Nessuna voce da mostrare qui al momento.', pt: 'Não há itens para mostrar aqui no momento.' },
  'No paid listings to show right now.': { es: 'No hay opciones de pago por ahora.', fr: 'Aucune offre payante pour le moment.', zh: '暂无收费条目。', de: 'Zurzeit gibt es keine kostenpflichtigen Einträge.', it: 'Nessuna voce a pagamento al momento.', pt: 'Nenhum item pago no momento.' },
  'A location is needed for nearby results.': { es: 'Se necesita una ubicación para ver resultados cercanos.', fr: 'Un emplacement est nécessaire pour afficher les résultats à proximité.', zh: '需要设置地点才能查看附近的结果。', de: 'Für Ergebnisse in der Nähe ist ein Standort nötig.', it: 'Serve una posizione per vedere i risultati vicini.', pt: 'É preciso informar uma localização para ver resultados próximos.' },
  'No nearby collections to show right now.': { es: 'No hay listas cercanas por ahora.', fr: 'Aucune sélection à proximité pour le moment.', zh: '附近暂无资源合集。', de: 'Zurzeit gibt es keine Sammlungen in der Nähe.', it: 'Nessuna raccolta nelle vicinanze al momento.', pt: 'Nenhuma coleção nas proximidades no momento.' },
  'No reviews have been marked helpful yet.': { es: 'Aún no se ha marcado ninguna opinión como útil.', fr: 'Aucun avis n’a encore été jugé utile.', zh: '还没有评价被标为有用。', de: 'Noch wurde keine Bewertung als hilfreich markiert.', it: 'Nessuna recensione è stata ancora segnalata come utile.', pt: 'Nenhuma avaliação foi marcada como útil ainda.' },
  'No recent listings to show right now.': { es: 'No hay novedades por ahora.', fr: 'Aucun ajout récent pour le moment.', zh: '暂无新增条目。', de: 'Zurzeit gibt es keine neuen Einträge.', it: 'Nessuna voce recente al momento.', pt: 'Nenhum item recente no momento.' },
  'No community patterns to show yet.': { es: 'Aún no hay patrones de la comunidad.', fr: 'Aucune tendance de la communauté pour le moment.', zh: '暂无社区趋势。', de: 'In der Community gibt es noch keine Muster.', it: 'Ancora nessuna tendenza della comunità.', pt: 'Ainda não há padrões da comunidade.' },
  'Community patterns couldn’t load.': { es: 'No se pudieron cargar los patrones de la comunidad.', fr: 'Impossible de charger les tendances de la communauté.', zh: '无法加载社区趋势。', de: 'Die Muster der Community konnten nicht geladen werden.', it: 'Impossibile caricare le tendenze della comunità.', pt: 'Não foi possível carregar os padrões da comunidade.' },
} satisfies Record<string, Record<Exclude<Language, 'en'>, string>>

export type Phrase = keyof typeof catalog

let more: { lang: Language; find: Find } | null = null

/** The rest of a language's words. True once they are here; without them (offline) the catalog above still works. */
export async function loadPhrases(lang: Language): Promise<boolean> {
  if (!isLanguage(lang) || lang === 'en') return false
  if (more?.lang === lang) return true
  try {
    // The whole file, not `{ default: words }`: with that, a production build leaves its phrases out.
    const words = await import(`./phrases/${lang}.json`).then((file) => file.default)
    // With the catalog above, whose words can be a value in one of these (“Paid · Online”).
    more = { lang, find: phraseBook(lang, { ...Object.fromEntries(Object.entries(catalog).map(([text, row]) => [text, row[lang]])), ...words }) }
    return true
  } catch {
    return false
  }
}

export function translate(lang: Language, english: string): string {
  if (!isLanguage(lang) || lang === 'en') return english
  if (Object.hasOwn(catalog, english)) return unbroken(lang, catalog[english as Phrase][lang] ?? english)
  return (more?.lang === lang ? more.find(english) : undefined) ?? english
}

/** What the page shows, from either place: for changeWords (lib/pageWords.ts). */
export function findWords(lang: Language): Find {
  return (pieces, attribute) => {
    const key = (typeof pieces === 'string' ? pieces : pieces.join('')).trim().replace(/\s+/g, ' ')
    if (lang !== 'en' && Object.hasOwn(catalog, key)) return unbroken(lang, catalog[key as Phrase][lang])
    return more?.lang === lang ? more.find(pieces, attribute) : undefined
  }
}

/** Insert values after translation, once. Values are never keys or replacement patterns. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (token, name: string) => Object.hasOwn(values, name) ? String(values[name]) : token)
}