const PROFILES = new Set(['super2', 'ultra4', 'ultra8']);
const SCENARIOS = new Set(['single', 'concurrent', 'cache']);

/** Accept current query links and older #profile=... explainer bookmarks. */
export function readTrafficSelection(search = '', hash = '', defaults = {}) {
  const query = new URLSearchParams(search);
  const fragment = new URLSearchParams(hash.replace(/^#/, ''));
  const rawProfile = query.get('profile') || fragment.get('profile') || hash.replace(/^#/, '');
  const profile = rawProfile === 'ultra8batch' ? 'ultra8' : rawProfile;
  const scenario = query.get('scenario') || fragment.get('scenario');
  return {
    profile: PROFILES.has(profile) ? profile : PROFILES.has(defaults.profile) ? defaults.profile : 'ultra8',
    scenario: SCENARIOS.has(scenario) ? scenario : SCENARIOS.has(defaults.scenario) ? defaults.scenario : 'single',
  };
}

export function trafficQuery({ profile, scenario }, fullscreen = false) {
  const query = new URLSearchParams();
  if (fullscreen) query.set('view', 'traffic');
  query.set('profile', PROFILES.has(profile) ? profile : 'ultra8');
  query.set('scenario', SCENARIOS.has(scenario) ? scenario : 'single');
  return query.toString();
}
