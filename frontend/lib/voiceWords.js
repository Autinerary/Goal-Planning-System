/**
 * What people say to the app in its other languages (lib/voiceCommands.ts has the English, which works in all of them).
 * Every entry is a list of ways to say one thing, written without capitals, accents or marks: “dónde estoy” is
 * “donde estoy”, “l’assistant” is “l assistant”, “schließen” is “schliessen”. The help that is read aloud
 * (VOICE_HELP) names these, and lib/voiceCommands.test.mjs checks that what it names is understood.
 *
 * @typedef {object} Spoken
 * @property {string} locale For the browser's speech service, when the browser itself isn't set to a kind of this language.
 * @property {string} polite Said before or after, and meaning nothing here.
 * @property {string} stop A whole sentence, like the eight after it.
 * @property {string} help
 * @property {string} where
 * @property {string} back
 * @property {string} read
 * @property {string} up
 * @property {string} down
 * @property {string} top
 * @property {string} bottom
 * @property {string} go How a sentence starts, like the three after it: a page, a button, or what to look for or ask comes next.
 * @property {string} click
 * @property {string} search
 * @property {string} ask
 * @property {string} [goLast] In German the verb can come last: “Kalender öffnen”.
 * @property {string} [clickLast]
 * @property {string} small Between the start and the name: “ir <a mi> calendario”.
 * @property {string} button After a button's name: “guardar <botón>”.
 * @property {string[]} places Each page's names, in the order of DESTINATIONS.
 * @property {{ next: string, back: string, skip: string }} intro In the voice-guided intro (app/components/FirstRunIntro.tsx).
 */

/** @type {Record<string, Spoken>} */
export const SPOKEN = {
  es: {
    locale: 'es-ES',
    polite: 'por favor|gracias|ahora|quiero|quisiera|puedes|podrias',
    stop: 'para|parar|pare|detener|detente|stop|alto|silencio|pausa|cancelar|deja de leer',
    help: 'ayuda|que puedo decir|comandos',
    where: 'donde estoy|que pagina es( esta)?|en que pagina estoy',
    back: '((ir|ve) )?(hacia )?atras|volver( atras)?|vuelve( atras)?|regresar?|pagina anterior',
    read: '(leer|lee|leeme)( (esta|la) pagina)?( en voz alta)?',
    up: '((deslizar?|desplazar?|ir|ve) )?(hacia |para )?arriba|subir|sube',
    down: '((deslizar?|desplazar?|ir|ve) )?(hacia |para )?abajo|bajar?',
    top: '((ir|ve|volver|vuelve) )?(al )?(principio|comienzo|inicio de la pagina)( de la pagina)?',
    bottom: '((ir|ve) )?(al )?final( de la pagina)?',
    go: 'ir|ve|vamos|abrir|abre|mostrar|muestra(me)?|llevame',
    click: '(hacer|haz|dar|da) clic|clic|clicar?|pulsar?|presionar?|tocar?|elegir|elige|seleccionar?',
    search: '(buscar?|encontrar|encuentra)( en resourcehub)?',
    ask: '(preguntar?|preguntale)( al asistente)?',
    small: 'a|al|en|el|la|los|las|mi|mis|tu|tus|sobre|boton',
    button: 'boton|enlace',
    places: [
      'camino|inicio|plan|panel', '(proximo|siguiente) (paso|hito)', 'calendario|agenda|horario|hoy', 'carreras?|metas|objetivos',
      'parada( en boxes)?|herramientas|pit stop', 'hare world|personas|gente|amigos|amistades|mensajes', 'diario|reflexion', 'asistente|chat',
      'stream|(explicar?|entender) un mensaje', 'agentes', '(pagina|centro) de ayuda', 'perfil|cuenta', 'ajustes|configuracion',
      '(ajustes de )?accesibilidad', 'resource ?hub|recursos|servicios', 'tidbits|comunidad', 'tienda|productos',
    ],
    intro: { next: 'siguiente|continuar?|adelante|sigue|vale|ok', back: 'atras|volver|anterior', skip: 'saltar?|omitir|cerrar|cierra|salir|terminar?|listo|lista|empezar|explorar' },
  },
  fr: {
    locale: 'fr-CA',
    polite: 's il (vous|te) plait|merci|maintenant|je (veux|voudrais)|pouvez vous|peux tu',
    stop: 'stop|arreter?|arretez|pause|silence|annuler',
    help: 'aide|aidez? moi|que puis je dire|commandes',
    where: 'ou suis je|quelle est cette page|c est quelle page',
    back: 'retour|((revenir|revenez|retourner|retournez|aller|allez) )?en arriere|page precedente',
    read: '(lire|lis|lisez)( (cette|la) page)?( a (voix haute|haute voix))?',
    up: '((defiler?|defilez|aller|allez|va) )?vers le haut|(re)?monter?|(re)?montez',
    down: '((defiler?|defilez|aller|allez|va) )?vers le bas|descendre|descendez|descends',
    top: '((aller|allez|va|retourner) )?(au debut|(tout )?en haut)( de la page)?',
    bottom: '((aller|allez|va) )?(a la fin|(tout )?en bas)( de la page)?',
    go: 'aller|allez|va|ouvrir|ouvre|ouvrez|afficher?|affichez|montrer|montrez?( moi)?',
    click: 'cliquer?|cliquez|clic|appuyer|appuie|appuyez|toucher?|touchez|choisir|choisis|choisissez|selectionner?|selectionnez',
    search: '(re)?(chercher?|cherchez)( sur resourcehub)?|trouver?|trouvez',
    ask: '(demander?|demandez)( a l assistant( virtuel)?)?|(poser?|posez) (une|la) question|question',
    small: 'a|au|aux|sur|le|la|les|l|mon|ma|mes|votre|vos|ton|ta|tes|bouton',
    button: 'bouton|lien',
    places: [
      'parcours|accueil|plan|tableau de bord', 'prochaine etape|etape suivante', 'calendrier|agenda|aujourd hui', 'courses?|objectifs|buts',
      'arret( au stand)?|outils|pit stop', 'hare world|gens|personnes|amis|messages', 'journal|reflexion', 'assistant( virtuel)?|chat|discussion',
      'stream|(expliquer|comprendre) un message', 'agents', '(page|centre) d aide', 'profil|compte', 'parametres|reglages',
      '(parametres d )?accessibilite', 'resource ?hub|ressources|services', 'tidbits|communaute', 'boutique|magasin|produits',
    ],
    intro: { next: 'suivante?|continuer?|avancer?|d accord|ok', back: 'retour|arriere|precedente?', skip: 'passer?|fermer?|quitter?|terminer?|fini|commencer|explorer' },
  },
  de: {
    locale: 'de-DE',
    polite: 'bitte|danke|jetzt|mal|ich (mochte|will)|(kannst|konntest) du',
    stop: 'stopp?|anhalten|halt|pause|ruhe|aufhoren|abbrechen|hor auf',
    help: 'hilfe|was kann ich sagen|befehle',
    where: 'wo bin ich|welche seite ist das',
    back: '(gehe? )?zuruck|zuruckgehen|vorherige seite',
    read: '(lies|lese)( (diese|die) seite)?( vor)?|((diese|die) )?seite vorlesen|vorlesen|lies (das|mir) vor',
    up: '((scrolle?|gehe?) )?(nach oben|hoch)( scrollen)?',
    down: '((scrolle?|gehe?) )?(nach unten|runter)( scrollen)?',
    top: '((scrolle?|gehe?) )?(ganz nach oben|(zum|an den) (seiten)?anfang)( der seite)?',
    bottom: '((scrolle?|gehe?) )?(ganz nach unten|(zum|ans) (seiten)?ende)( der seite)?',
    go: 'gehe?|offne|zeige?( mir)?|bring mich',
    goLast: 'offnen|anzeigen|gehen',
    click: 'klicke?|drucke?|tippe?|wahle?',
    clickLast: '(an)?klicken|drucken|antippen|auswahlen',
    search: '(suche?|finde)( in resourcehub)?( nach)?',
    ask: 'frage?( den assistenten)?',
    small: 'auf|zu|zum|zur|den|die|das|der|dem|mein|meine|meinen|meinem|meiner|dein|deine|deinen|button|schaltflache',
    button: 'button|schaltflache|link',
    places: [
      'weg|startseite|plan|ubersicht', 'nachste[nrms]? (schritt|meilenstein)', 'kalender|terminplan|heute', 'etappen?|rennen|ziele',
      'boxenstopp|werkzeuge|hilfsmittel|pit stop', 'hare world|leute|menschen|freunde|nachrichten', 'tagebuch|journal', 'assistent(en)?|chat',
      'stream|nachricht (erklaren|verstehen)', 'meinen? (assistenten|agenten)|agenten', 'hilfeseite|hilfe seite', 'profil|konto', 'einstellungen',
      'barrierefreiheit( einstellen)?', 'resource ?hub|angebote|dienste', 'tidbits|community|gemeinschaft', 'laden|shop|produkte',
    ],
    intro: { next: 'weiter|nachste[rs]?|okay|ok', back: 'zuruck|vorherige[rs]?', skip: 'uberspringen|schliessen|beenden|fertig|starten|los|stopp?' },
  },
  it: {
    locale: 'it-IT',
    polite: 'per favore|grazie|adesso|ora|vorrei|voglio|puoi|potresti',
    stop: 'stop|fermati|ferma|basta|pausa|silenzio|annulla|smetti( di leggere)?',
    help: 'aiuto|(che )?cosa posso dire|comandi',
    where: 'dove (mi trovo|sono)|che pagina e( questa)?',
    back: '((torna|tornare|vai) )?indietro|pagina precedente',
    read: '(leggi|leggere|leggimi)( (questa|la) pagina)?( ad alta voce)?',
    up: '((scorri|scorrere|vai) )?(verso l alto|in su|su)|sali',
    down: '((scorri|scorrere|vai) )?(verso il basso|in giu|giu)|scendi',
    top: '((vai|torna|tornare) )?(all inizio|in cima)( (della|alla) pagina)?',
    bottom: '((vai|andare) )?(alla fine|in fondo)( (della|alla) pagina)?',
    go: 'vai|andare|apri|aprire|mostra(mi)?|mostrare|portami',
    click: '(fai|fare) clic|clicca|cliccare|clic|premi|premere|tocca|toccare|scegli|scegliere|seleziona|selezionare',
    search: '(cerca|cercare|trova|trovare)( su resourcehub)?',
    ask: '(chiedi|chiedere|domanda)( all assistente)?',
    small: 'a|al|alla|allo|ai|alle|all|su|sul|sulla|il|la|lo|i|le|gli|l|mio|mia|miei|mie|tuo|tua|pulsante',
    button: 'pulsante|link',
    places: [
      'percorso|home|piano', 'prossimo (passo|traguardo)|passo successivo', 'calendario|agenda|oggi', 'tapp[ae]|gare|obiettivi',
      'sosta( ai box)?|strumenti|pit stop', 'hare world|persone|amici|messaggi', 'diario|riflessione', 'assistente|chat',
      'stream|(spiegare?|capire) un messaggio', 'agenti', 'pagina (di|d|dell) aiuto|centro assistenza', 'profilo|account', 'impostazioni',
      '(impostazioni di )?accessibilita', 'resource ?hub|risorse|servizi', 'tidbits|comunita|community', 'negozio|prodotti',
    ],
    intro: { next: 'avanti|continua|prosegui|successivo|ok|va bene', back: 'indietro|precedente', skip: 'salta|chiudi|esci|termina|finito|inizia|esplora|stop' },
  },
  pt: {
    locale: 'pt-BR',
    polite: 'por favor|obrigad[oa]|agora|quero|gostaria de|voce pode|pode',
    stop: 'parar|pare|para|stop|pausa|silencio|cancelar|chega',
    help: 'ajuda|o que (eu )?posso dizer|comandos',
    where: 'onde (eu )?estou|que pagina e esta',
    back: 'voltar?|volte|((ir|va) )?para tras|pagina anterior',
    read: '(ler|leia|le)( (esta|a) pagina)?( em voz alta)?',
    up: '((rolar?|role|ir|va) )?para cima|subir|suba',
    down: '((rolar?|role|ir|va) )?para baixo|descer|desca',
    top: '((ir|va|voltar) )?(para o |ao )?(topo|comeco|inicio da pagina)( da pagina)?',
    bottom: '((ir|va) )?(para o |ao )?(fim|final)( da pagina)?',
    go: 'ir|va|abrir|abra|abre|mostrar?|mostre|me leve',
    click: 'clicar?|clique|pressionar?|pressione|apertar?|aperte|tocar?|toque|escolher|escolha|selecionar?|selecione',
    search: '(pesquisar?|pesquise|buscar?|busque|procurar?|procure|encontrar|encontre)( no resourcehub)?( por)?',
    ask: '(perguntar?|pergunte)( (ao|para o) assistente)?',
    small: 'a|ao|o|os|as|para|pra|em|no|na|meu|minha|meus|minhas|seu|sua|botao',
    button: 'botao|link',
    places: [
      'caminho|inicio|plano|painel', 'proximo (passo|marco)|passo seguinte', 'calendario|agenda|hoje', 'etapas?|corridas|metas|objetivos',
      'parada( nos boxes)?|ferramentas|pit stop', 'hare world|pessoas|amigos|mensagens', 'diario|reflexao', 'assistente|chat|conversa',
      'stream|(explicar?|entender) uma mensagem', 'agentes', '(pagina|central) de ajuda', 'perfil|conta', 'configuracoes|ajustes',
      '(configuracoes de )?acessibilidade', 'resource ?hub|recursos|servicos', 'tidbits|comunidade', 'loja|produtos',
    ],
    intro: { next: 'seguinte|proximo|continuar?|avancar?|ok', back: 'voltar?|volte|anterior', skip: 'pular?|fechar?|sair|terminar|pronto|pronta|comecar|explorar|parar' },
  },
  zh: {
    locale: 'zh-CN',
    polite: '请|谢谢|现在|我想|我要|帮我',
    stop: '停止?|停下来?|停止朗读|别读了|不要读了|安静|暂停|取消',
    help: '帮助|我(可以|能)说什么|有哪些指令|指令',
    where: '我在哪(里|儿)?|这是(什么|哪个)页面',
    back: '返回|后退|回去|(返回)?上一页',
    read: '(朗读|读|念)(一下)?((这个?|本|此)(页面?))?',
    up: '(向|往)上(滚动|滑动?|翻)?|上滑',
    down: '(向|往)下(滚动|滑动?|翻)?|下滑',
    top: '(回到|到|返回|滚动到)?(页面)?(最上面|顶部|开头)',
    bottom: '(到|滚动到)?(页面)?(最下面|底部|末尾)',
    go: '转到|打开|前往|进入|带我去|去|显示|看(一下)?',
    click: '点击|点(一下)?|按下?|选择|选中',
    search: '搜索|查找|寻找|搜(一下)?|找(一下)?|查(一下)?',
    ask: '(提问|询问|问)(助手)?',
    small: '我的|你的|这个|那个',
    button: '按钮|链接|页面',
    places: [
      '路径|主页|首页|计划', '下一(步|个步骤|个里程碑)', '日历|日程|今天', '赛程|目标', '维修站|工具', 'hareworld|人们|朋友|好友|消息', '日志|日记|反思', '助手|聊天',
      'stream|解释消息|看懂消息', '我的助手|智能体', '帮助(页面|中心)', '个人资料|账户', '设置', '无障碍(设置)?', 'resourcehub|资源|服务', 'tidbits|社区', '商店|产品',
    ],
    intro: { next: '下一步|下一个|继续|好的?', back: '返回|上一步|上一个|后退', skip: '跳过|关闭|退出|完成|结束|开始|探索|停止' },
  },
}
