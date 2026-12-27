// Corrected by hand: these win over what build.mjs was given (one word can only stand for one thing).
// In order: Spanish, French, Chinese, German, Italian, Portuguese.
export const FIXED = {
  children: ['niños|niñas|niñes|niñxs|hijos|hijas|infantil|infantiles', 'enfants|enfant', '儿童|兒童|孩子|孩子们|小孩|小孩子|小朋友', 'Kinder|Kindern|Kindes', 'bambini|bambine|figli|figlie', 'crianças|filhos|filhas|infantil|infantis'],
  child: ['niño|niña', '', '', 'Kind', 'bambino|bambina', 'criança'],
  boys: ['varones|muchachos', '', '', '', '', ''],
  girls: ['muchachas', '', '', '', 'ragazze', ''],
  son: ['hijo', 'fils', '儿子|兒子', 'Sohn', 'figlio', 'filho'],
  daughter: ['hija', 'fille', '女儿|女兒', 'Tochter', 'figlia', 'filha'],
  café: ['café|cafés|cafetería|cafeterías', 'café|cafés', '', '', '', 'café|cafés|cafeteria'],
  job: ['trabajo|trabajos|laboral|laborales', 'emploi|emplois', '工作|职位|職位', 'Arbeit|Job|Stelle', 'lavoro|lavori|lavorativo|lavorativa', 'emprego|empregos|trabalho|trabalhos'],
  'job coaching': ['', 'accompagnement professionnel|accompagnement à l’emploi|accompagnement en emploi', '', '', '', ''],
  'career counselling': ['', '', '就业指导|就業指導|职业指导|職業指導|就业咨询', '', '', ''],
  housing: ['casa|casas', 'maison|maisons', '房子|租房', 'Haus|Häuser', '', 'casa|casas'],
  benefits: ['prestaciones|prestación|beneficios|subsidio|subsidios', 'prestations|prestation|allocations|allocation|aides sociales', '福利|福利金|补助|補助|津贴|津貼', 'Leistungen|Sozialleistungen', 'sussidi|sussidio|indennità', 'benefícios|benefício|auxílios'],
  'disability benefits': ['prestaciones por discapacidad|prestación por discapacidad|beneficios por discapacidad|pensión por discapacidad|pensión de discapacidad|ayudas por discapacidad|subsidio por discapacidad',
    'prestations d’invalidité|prestations pour personnes handicapées|pension d’invalidité|allocation handicapé|allocations handicap', '残疾福利|殘疾福利|残障福利|殘障福利|残疾补助|殘疾補助|残疾津贴|殘疾津貼|伤残津贴|傷殘津貼|残疾人福利',
    'Leistungen bei Behinderung|Leistungen für Menschen mit Behinderung|Erwerbsminderungsrente|Behindertengeld', 'pensione di invalidità|assegno di invalidità|indennità di accompagnamento|sussidi per disabili', 'benefícios por deficiência|benefício por deficiência|benefício por invalidez|pensão por invalidez|auxílio por deficiência'],
  quiet: ['tranquilo|tranquila|tranquilos|tranquilas|silencioso|silenciosa', 'calme|calmes|tranquille|tranquilles', '', 'ruhig|ruhige|ruhiger|ruhiges|ruhigen', 'tranquillo|tranquilla|tranquilli|silenzioso|silenziosa', 'tranquilo|tranquila|silencioso|silenciosa'],
  counselling: ['orientación psicológica|asesoramiento|asesoría', 'consultation|consultations|counseling', '心理咨询|心理諮詢|心理諮商|心理辅导|心理輔導|咨询|諮詢|辅导|輔導', 'Beratung|Beratungen|Beratungsstelle|Beratungsstellen', '', 'aconselhamento'],
  'online counselling': ['terapia en línea|terapia por internet|consejería en línea', 'thérapie en ligne|consultation en ligne|téléconsultation', '在线咨询|在線諮詢|线上咨询|線上諮詢|网上咨询|網上輔導', 'Online-Beratung|Onlineberatung|Online-Therapie|Onlinetherapie', 'terapia online|consulenza online', 'terapia online|terapia pela internet'],
  group: ['grupo|grupos', 'groupe|groupes', '小组|小組|团体|團體', 'Gruppe|Gruppen', 'gruppo|gruppi', 'grupo|grupos'],
  support: ['apoyo|apoyos|soporte', 'soutien|accompagnement|appui', '支持|支援|扶持|援助', 'Unterstützung|Begleitung|Betreuung', 'supporto|sostegno', 'apoio|apoios|suporte'],
  services: ['servicios', 'services', '服务|服務|服务机构|服務機構', 'Dienste|Angebote|Dienstleistungen', 'servizi', 'serviços'],
  service: ['servicio', '', '', 'Dienst|Angebot', 'servizio', 'serviço'],
  therapist: ['terapeuta|terapeutas', 'thérapeute|thérapeutes', '治疗师|治療師|治疗员', 'Therapeut|Therapeutin|Therapeuten|Therapeutinnen', 'terapeuta|terapeuti|terapista|terapisti', 'terapeuta|terapeutas'],
  psychologist: ['psicólogo|psicóloga|psicólogos|psicólogas', 'psychologue|psychologues|psy', '心理学家|心理學家|心理师|心理師|心理医生|心理醫生', 'Psychologe|Psychologin|Psychologen', 'psicologo|psicologa|psicologi', 'psicólogo|psicóloga|psicólogos|psicólogas'],
  autism: ['autismo|TEA|trastorno del espectro autista|espectro autista', 'autisme|TSA|trouble du spectre de l’autisme|spectre de l’autisme', '自闭症|自閉症|孤独症|孤獨症|自闭|自閉|自闭症谱系|自閉症譜系', 'Autismus|Autismus-Spektrum|ASS|Autismusspektrum', 'autismo|disturbo dello spettro autistico|spettro autistico', 'autismo|TEA|transtorno do espectro autista|espectro autista'],
  autistic: ['autista|autistas', 'autiste|autistes|autistique', '自闭症患者|自閉症患者|自闭症人士|自閉症人士|自闭者', 'autistisch|autistische|autistischen|autistischer|autistisches|Autist|Autistin|Autisten', 'autistico|autistica|autistici|autistiche', 'autista|autistas'],
  ADHD: ['TDAH|trastorno por déficit de atención|déficit de atención e hiperactividad|hiperactividad', 'TDAH|TDA|trouble du déficit de l’attention|hyperactivité', '多动症|多動症|注意力不足过动症|注意力不足過動症|过动症|過動症|注意力缺陷多动障碍', 'ADHS|ADS|Aufmerksamkeitsdefizit|Hyperaktivität', 'disturbo da deficit di attenzione|iperattività|deficit di attenzione', 'TDAH|déficit de atenção|transtorno do déficit de atenção|hiperatividade'],
  'cannot afford': ['no puedo pagar|no puedo pagarlo|no me alcanza|no me lo puedo permitir', 'pas les moyens|je n’ai pas les moyens|je ne peux pas payer|peux pas payer', '付不起|负担不起|負擔不起|承担不起|没钱付|沒錢付', 'kann ich mir nicht leisten|nicht leisten|kann nicht bezahlen|nicht bezahlen', 'non posso pagare|non posso permettermelo|non me lo posso permettere', 'não posso pagar|não consigo pagar|não tenho como pagar'],
  'no money': ['sin dinero|no tengo dinero|poco dinero|sin recursos', 'sans argent|pas d’argent|peu d’argent|petit budget', '没有钱|沒有錢|没钱|沒錢|钱不多|錢不多', 'kein Geld|ohne Geld|wenig Geld', 'senza soldi|non ho soldi|pochi soldi', 'sem dinheiro|não tenho dinheiro|pouco dinheiro'],
  'English speaking': ['angloparlante|angloparlantes|anglófono', 'anglophone|anglophones', '', '', 'anglofono|anglofona', 'anglófono|falante de inglês'],
  'French speaking': ['francófono|francófona|francófonos', 'francophone|francophones', '法语区', '', 'francofono|francofona|francofoni', 'francófono|francófona'],
  'Spanish speaking': ['hispanohablante|hispanohablantes|hispanoparlante|hispanoparlantes', 'hispanophone|hispanophones', '', '', 'ispanofono|ispanofoni', 'hispanofalante|hispanofalantes'],
  'Portuguese speaking': ['lusófono|lusófona', 'lusophone|lusophones', '', '', 'lusofono', 'lusófono|lusófona|lusófonos'],
  'Arabic speaking': ['arabófono|arabohablante', 'arabophone|arabophones', '', '', 'arabofono', 'arabófono'],
  'Chinese speaking': ['sinohablante', 'sinophone|sinophones', '华语|華語|中文服务|中文服務', '', 'sinofono', ''],
}
// Places people in Canada name in their own language that have no line in english.mjs. Same order.
export const NAMED = {
  'Quebec City': ['ciudad de Quebec', 'ville de Québec|Québec City', '魁北克城|魁北克市', 'Quebec-Stadt|Stadt Québec', 'città di Québec', 'cidade de Quebec|cidade do Quebec|cidade de Quebeque|cidade do Quebeque'],
  'Northern Ontario': ['', '', '安省北部|北安省|北安大略', 'Nordontario', '', ''],
  'Southern Ontario': ['', '', '安省南部|南安省|南安大略', 'Südontario', '', ''],
  'Eastern Ontario': ['', '', '安省东部|安省東部|东安省|東安省', 'Ostontario', '', ''],
  'Southwestern Ontario': ['', '', '安省西南部|西南安省', 'Südwestontario', '', ''],
  'Greater Toronto Area': ['', 'région du Grand Toronto', '大多伦多地区|大多倫多地區|大多地区|大多地區|多伦多地区|多倫多地區|大多区|大多區', '', '', ''],
  'Metro Vancouver': ['', '', '大温哥华地区|大溫哥華地區|大温地区|大溫地區|大温|大溫', '', '', ''],
  'Peel Region': ['', '', '皮尔区|皮爾區|皮尔地区|皮爾地區|皮尔|皮爾', '', '', ''],
  'York Region': ['', '', '约克区|約克區|约克地区|約克地區', '', '', ''],
  'Durham Region': ['', '', '杜兰区|杜蘭區|杜兰地区|杜蘭地區|达勒姆区|達勒姆區|达勒姆地区|達勒姆地區', '', '', ''],
  'Halton Region': ['', '', '荷顿区|荷頓區|哈尔顿区|哈爾頓區|荷顿地区|荷頓地區|哈尔顿地区|哈爾頓地區', '', '', ''],
  'Waterloo Region': ['', '', '滑铁卢地区|滑鐵盧地區', '', '', ''],
  'Niagara Region': ['', '', '尼亚加拉地区|尼亞加拉地區', '', '', ''],
  'York University': ['', '', '约克大学|約克大學', '', '', ''],
  'McMaster University': ['', '', '麦克马斯特大学|麥克馬斯特大學|麦马大学|麥馬大學|麦马|麥馬', '', '', ''],
  'Western University': ['', '', '西安大略大学|西安大略大學|韦仕敦大学|韋仕敦大學', '', '', ''],
  "Queen's University": ['', '', '女王大学|女王大學|皇后大学|皇后大學', '', '', ''],
  'Toronto Metropolitan University': ['', '', '多伦多都会大学|多倫多都會大學|多伦多城市大学|多倫多城市大學', '', '', ''],
  'McGill University': ['', '', '麦吉尔大学|麥吉爾大學|麦基尔大学|麥基爾大學|麦吉尔|麥吉爾', '', '', ''],
  'Concordia University': ['', '', '康考迪亚大学|康考迪亞大學|康考迪亚|康考迪亞', '', '', ''],
  'University of British Columbia': ['', '', '英属哥伦比亚大学|英屬哥倫比亞大學|不列颠哥伦比亚大学|不列顛哥倫比亞大學|卑诗大学|卑詩大學', '', '', ''],
  'Simon Fraser University': ['', '', '西蒙菲莎大学|西蒙菲莎大學|西蒙弗雷泽大学|西門菲沙大學', '', '', ''],
}

// Everyday English that is a word in one of the other languages too, beside the ones build.mjs finds in our own texts.
export const ENGLISH_TOO = `ad addictions adolescent afro agenda aggression allocation angst arcade asl assurance automobile barbershop basket beanbag bin blonde boulder
  bouldering bus cane comment commerce concerto cordial counselor creche depressive diagnose die digital dove evaluation exclusion exterior extracurricular football fur gaming
  gut gymnasium habitation handicap hat hay headphone homosexual horticulture institution insult intimidation islam itinerant judo kind labor lager latinx lecture lgbtqia
  maestro manner maternal micro migrant migration mindfulness mutter nanny negligence net notebook organisation organisations organizer patron persona portable postnatal
  pouf practise profession puff reduction refuge reminder representation reunion roller sad seminar sin solitude soy spectacle spectacles spinner squishy still strand
  taller tension theater tier tram transport tumor valor veteran was web workout zoos`.split(/\s+/)
