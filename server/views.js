// Qué ve cada rol. Todo lo privado del DM se filtra AQUÍ, en el servidor:
// a un jugador nunca le llega por la red (ni siquiera mirando las herramientas del navegador).

export function sceneForPlayers(scene) {
  if (!scene) return null;
  return {
    id: scene.id,
    name: scene.name,
    bg: scene.bg,
    grid: scene.grid,
    fog: scene.fog,
    items: scene.items.filter((i) => !i.hidden),
  };
}

export function itemVisibleToPlayers(campaign, sceneId, item) {
  return sceneId === campaign.activeSceneId && item && !item.hidden;
}

export function handoutVisibleTo(handout, name) {
  return handout.sharedWith === 'all' || (Array.isArray(handout.sharedWith) && handout.sharedWith.includes(name));
}

export function chatVisibleTo(msg, role, name) {
  if (role === 'dm') return true;
  if (!msg.private) return true;
  // Mensajes privados: el autor y el DM. Las tiradas ocultas del DM no las ve nadie más.
  return msg.from === name && msg.role !== 'dm';
}

export function publicAudio(audio) {
  return { channels: audio.channels };
}

export function publicSettings(settings) {
  return { permissions: settings.permissions };
}

export function initiativeFor(initiative, role) {
  if (role === 'dm') return initiative;
  const entries = initiative.entries.filter((e) => !e.hidden);
  const current = initiative.entries[initiative.turn];
  return {
    round: initiative.round,
    entries,
    turn: current && !current.hidden ? entries.indexOf(current) : -1,
  };
}

export function showingFor(campaign, role, name) {
  const s = campaign.showing;
  if (!s) return null;
  if (role === 'dm') return s;
  if (s.to !== 'all' && !(Array.isArray(s.to) && s.to.includes(name))) return null;
  if (s.handoutId) {
    const h = campaign.handouts.find((x) => x.id === s.handoutId);
    if (!h) return null;
    return { ...s, handout: h };
  }
  return s; // texto leído en voz alta (sin documento asociado)
}

export function handoutsFor(campaign, role, name) {
  if (role === 'dm') return campaign.handouts;
  return campaign.handouts.filter((h) => handoutVisibleTo(h, name));
}

export function viewFor(campaign, role, name) {
  const common = {
    id: campaign.id,
    name: campaign.name,
    activeSceneId: campaign.activeSceneId,
    audio: publicAudio(campaign.audio),
    initiative: initiativeFor(campaign.initiative, role),
    chat: campaign.chat.filter((m) => chatVisibleTo(m, role, name)).slice(-150),
    handouts: handoutsFor(campaign, role, name),
    showing: showingFor(campaign, role, name),
    players: campaign.players,
  };
  if (role === 'dm') {
    return {
      ...common,
      settings: campaign.settings,
      scenes: campaign.scenes,
      assets: campaign.assets,
      audioDm: { playlists: campaign.audio.playlists, sfx: campaign.audio.sfx },
      narrative: campaign.narrative,
    };
  }
  const active = campaign.scenes.find((s) => s.id === campaign.activeSceneId);
  return {
    ...common,
    settings: publicSettings(campaign.settings),
    scenes: [sceneForPlayers(active)],
  };
}
