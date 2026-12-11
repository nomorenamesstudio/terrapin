// The English dictionary. Every user-visible string lives here; `t()` only accepts
// these keys, so a typo or a missing entry fails the type check. Other locales are
// `Partial<typeof en>` and fall back to English for anything they do not translate.
export const en = {
  'meta.title': 'Terrapin: find the country for the flag',
  'meta.description':
    'Find the country for the flag on a 3D globe. Free and open source, no account, and nothing leaves your browser.',
  'meta.ogDescription':
    'Find the country for the flag on a 3D globe. Practice, Zen and Timed modes. Free, open source, no account, and nothing leaves your browser.',

  'loader.waking': 'Waking the turtle\u2026',
  'loader.sharpening': 'Sharpening toothpicks\u2026',
  'loader.ironing': 'Ironing the flags\u2026',
  'loader.unrolling': 'Unrolling the oceans\u2026',
  'loader.looking': 'Looking for the next flag\u2026',
  'loader.message': 'Loading the world',

  'region.europe': 'Europe',
  'region.africa': 'Africa',
  'region.americas': 'Americas',
  'region.asia': 'Asia & Oceania',
  'region.world': 'World',

  'mode.practice': 'Practice',
  'mode.zen': 'Zen',
  'mode.speedrun': 'Timed',

  'level.easy': 'Easy',
  'level.medium': 'Medium',
  'level.hard': 'Hard',
  'zenLevel.easy': 'Easy',
  'zenLevel.normal': 'Normal',
  'zenLevel.hard': 'Hard',

  'start.hint.easy': 'Country names and borders shown.',
  'start.hint.medium': 'Borders shown, no names.',
  'start.hint.hard': 'No names, no borders, true-size microstates.',
  'start.zenHint.easy': 'Names on the globe and on the flag. Progress saved.',
  'start.zenHint.normal': 'Flag with the country name. Progress saved.',
  'start.zenHint.hard': 'Flag only. Progress saved.',
  'start.practiceHint': 'Names on the globe. A clock for fun, nothing saved.',
  'start.best': 'Best {time}.',
  'start.start': 'Start',
  'start.continue': 'Continue',

  'aria.statistics': 'Statistics',
  'aria.settings': 'Settings',
  'aria.mode': 'Mode',
  'aria.difficulty': 'Difficulty',
  'aria.region': 'Region',
  'aria.runFinished': 'Run finished',
  'aria.backToStart': 'Back to start',
  'aria.backToMenu': 'Back to menu',
  'aria.restart': 'Restart',
  'aria.stopReplay': 'Stop replay',
  'aria.cardTheme': 'Card theme',
  'aria.cardGlobe': 'Card globe',

  'common.back': 'Back',
  'common.close': 'Close',

  'hud.hints': 'Hints',
  'hud.stop': 'Stop',
  'hud.leaveTitle': 'Leave this run?',
  'hud.leaveHint': "Your time won't be saved.",
  'hud.keepPlaying': 'Keep playing',
  'hud.leave': 'Leave',
  'hud.miss': 'Miss: {name} (+{penalty} s)',
  'hud.missNoPenalty': 'Miss: {name}',
  'hud.practiceDone': 'All {total} flags placed in {time}',
  'hud.practiceLabel': 'Practice',
  'ocean': 'ocean',

  'end.playAgain': 'Play again',
  'end.watchReplay': 'Watch replay',
  'end.share': 'Share',
  'end.backToMenu': 'Back to menu',
  'end.miss': { one: '{n} miss', other: '{n} misses' },
  'end.newBest': 'New best, {misses}',
  'end.flags': { one: '{n} flag', other: '{n} flags' },

  'share.title': 'Share card',
  'share.previewAlt': 'Preview of the share card',
  'share.share': 'Share',
  'share.shared': 'Shared',
  'share.failed': 'Share failed',
  'share.saved': 'Image saved',
  'share.cardLevel': '{region} \u00b7 {level} \u00b7 {flags}',
  'share.misses': '\u00b7 {misses}',
  'share.seed': 'seed {seed}',
  'share.more': '+{n} more',

  'loading.cork.title': 'Preparing the cork globe',
  'loading.cork.text': 'Preparing the cork globe\u2026',
  'loading.zen.title': 'Preparing Zen',
  'loading.zen.text': 'Preparing the cork globe\u2026',
  'loading.carving': 'Carving the mountains\u2026',
  'loading.sanding': 'Sanding the cork\u2026',
  'loading.painting': 'Painting the oceans\u2026',
  'loading.gluing': 'Gluing the coastlines\u2026',
  'notice.corkFailed': 'Cork could not load. Atlas is showing.',
  'notice.zenFailed': 'Zen could not load. Timed is ready.',
  'error.load': 'Could not load. Check your connection and reload.',

  'settings.title': 'Settings',
  'settings.language': 'Language',
  'language.auto': 'Auto',
  'settings.theme': 'Theme',
  'theme.system': 'System',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'settings.themeHint': "System follows your device's light or dark setting.",
  'settings.globeStyle': 'Globe style',
  'style.atlas': 'Atlas',
  'style.lowpoly': 'Low-poly',
  'style.cork': 'Cork',
  'settings.styleHint.atlas': 'Painted terrain, borders and coastlines.',
  'settings.styleHint.lowpoly': 'Flat faceted colours with soft light, like the loader.',
  'settings.styleHint.cork': 'Carved cork relief and a painterly fill, like Zen.',
  'settings.aim': 'Aim',
  'reticle.dot': 'Dot',
  'reticle.laser': 'Laser',
  'reticle.crosshair': 'Crosshair',
  'reticle.shadow': 'Shadow',
  'settings.aimHint': 'What marks the spot under the flag.',
  'settings.worldView': 'World view',
  'settings.worldP':
    'Terrapin is a game about maps, not about politics. Borders are contested in many places, and nothing here is meant to take a side or to offend anyone. These are simply the choices that make the game playable, and World view lets you set it up your own way.',
  'settings.sovereign': 'Sovereign areas',
  'settings.sovereignHint':
    'All four are on by default. A place you switch off has no flag of its own and counts as part of another country: Vatican City as Italy, Palestine as Israel, Kosovo as Serbia, Taiwan as China.',
  'settings.crimea': 'Crimea',
  'settings.disputed': 'How the disputed places are drawn',
  'settings.exception.crimea': 'Crimea is drawn as Ukraine, or as Russia when you choose it above.',
  'settings.exception.golan':
    'The Golan Heights are drawn as Syria; East Jerusalem as Palestine and West Jerusalem as Israel.',
  'settings.exception.cyprus': 'Cyprus is drawn as the whole island; northern Cyprus is not separate.',
  'settings.exception.sahara': 'Western Sahara is drawn as its own territory, not as part of Morocco.',
  'settings.exception.somaliland': 'Somaliland is drawn as part of Somalia.',
  'settings.exception.kashmir': 'Kashmir is left as Natural Earth draws it.',
  'settings.aboutMap': 'About the map',
  'settings.aboutMapP':
    'Atlas paints the globe with satellite terrain, Low-poly follows the loader, and Cork uses the same carved NOAA relief as Zen.',
  'settings.source.naturalEarth.name': 'Natural Earth 5.1.2',
  'settings.source.naturalEarth.desc': 'for country shapes, borders and coastlines.',
  'settings.source.noaa.name': 'NOAA ETOPO 2022',
  'settings.source.noaa.desc':
    '(public domain) for the Zen and Cork relief and bathymetry, exaggerated so mountains read.',
  'settings.source.nasa.name': 'NASA Blue Marble',
  'settings.source.nasa.desc':
    '(public domain) for the painted terrain and ocean, and the painterly coat the Zen and Cork globes reveal.',
  'settings.credits': 'Credits',
  'settings.credit.flags': 'flag-icons',
  'settings.credit.flagsDesc': 'for the flags,',
  'settings.credit.icons': 'Phosphor',
  'settings.credit.iconsDesc': 'for the icons.',
  'settings.credit.fonts1': 'Fraunces',
  'settings.credit.and': 'and',
  'settings.credit.fonts2': 'Figtree',
  'settings.credit.fontsDesc': 'for the type, served by the app.',

  'stats.title': 'Statistics',
  'stats.thisDevice': 'This device',
  'stats.runsStarted': 'Runs started',
  'stats.runsFinished': 'Runs finished',
  'stats.totalMisses': 'Total misses',
  'stats.bestTimes': 'Best times',
  'stats.bestHint': 'Per region, level and World view. A dash means no finish yet.',
  'stats.bestCaption': 'Best time per region and level',
  'stats.region': 'Region',
  'stats.graphTitle': 'Times over runs',
  'stats.reset': 'Reset',
  'stats.keepP': 'Best times and run history are kept on this device only.',
  'stats.resetButton': 'Reset statistics',
  'stats.resetTitle': 'Reset statistics?',
  'stats.resetWarning':
    'This clears every best time and all run history on this device. It cannot be undone.',
  'stats.keepStatistics': 'Keep statistics',
  'stats.resetConfirm': 'Yes, reset everything',
  'stats.resetDone': 'Statistics reset.',
  'stats.empty': 'No {level} runs in {region} yet',
  'stats.emptyHint': 'Finish a Timed run to see your times here.',
  'stats.runs': { one: '{n} run', other: '{n} runs' },
  'stats.summary': '{runs} \u00b7 fastest {fastest} \u00b7 slowest {slowest}',
  'stats.first': 'First',
  'stats.latest': 'Latest',
  'stats.run': 'Run',
  'stats.time': 'Time',
  'stats.caption': 'Finished run times for {region}, {level}.',

  'trend.none': 'No finished runs yet for this region and level.',
  'trend.one': 'One finished run so far. Play more to see whether you are getting faster or slower.',
  'trend.sameTwo': 'Your latest run matched the one before.',
  'trend.fasterTwo': 'Your latest run was {time} faster than the one before.',
  'trend.slowerTwo': 'Your latest run was {time} slower than the one before.',
  'trend.sameMany': 'Your times are holding steady: the latest half averages about the same as the first.',
  'trend.fasterMany': 'You are getting faster: the latest half averages {time} less than the first half.',
  'trend.slowerMany': 'You are getting slower: the latest half averages {time} more than the first half.',

  'zen.label': 'Zen',
  'zen.instructions':
    'Arrow keys move the globe, plus and minus zoom, and Space or Enter places the flag.',
  'zen.startOver': 'Start over',
  'zen.mute': 'Mute sound',
  'zen.unmute': 'Unmute sound',
  'zen.endTitle': 'Your globe is painted',
  'zen.flagsPlaced': { one: '{n} flag placed', other: '{n} flags placed' },
  'zen.resetTitle': 'Start over?',
  'zen.resetHint': 'This clears the paint and pins for this region, level and World view.',
  'zen.keepPainting': 'Keep painting',
  'zen.thatIs': "That's {name}",
  'zen.thatIsSea': "That's the sea",

  'credit.madeWith': 'Made with ',
  'credit.love': 'love',
  'credit.by': ' by ',

  'country.VA': 'Vatican City',
  'country.PS': 'Palestine',
  'country.XK': 'Kosovo',
  'country.TW': 'Taiwan',
  'country.X-USG': 'US Naval Base Guantanamo Bay',
  'country.X-BRI': 'Brazilian Island',
  'country.X-KAS': 'Siachen Glacier',
  'country.X-KAB': 'Baikonur Cosmodrome',
  'country.X-SPI': 'Southern Patagonian Ice Field',
  'country.X-BRT': 'Bir Tawil',
  'country.X-IOA': 'Indian Ocean Territories',
  'country.X-CSI': 'Coral Sea Islands',
  'country.X-PGA': 'Spratly Islands',
  'country.X-CLP': 'Clipperton Island',
  'country.X-ATC': 'Ashmore and Cartier Islands',
  'country.X-BJN': 'Bajo Nuevo Bank (Petrel Islands)',
  'country.X-SER': 'Serranilla Bank',
  'country.X-SCR': 'Scarborough Reef',

  'debug.end': 'Debug: end',
} as const;

export type EnDict = typeof en;
/** Keys whose value is a plain string, accepted by t(). */
export type MessageKey = {
  [K in keyof EnDict]: EnDict[K] extends string ? K : never;
}[keyof EnDict];
/** Keys whose value is a plural forms object, accepted by plural(). */
export type PluralKey = {
  [K in keyof EnDict]: EnDict[K] extends string ? never : K;
}[keyof EnDict];
/** Any other locale: partial, so untranslated keys fall back to English. */
export type PluralForms = {
  one?: string;
  other: string;
  zero?: string;
  two?: string;
  few?: string;
  many?: string;
};
export type Dictionary = {
  [K in keyof EnDict]?: EnDict[K] extends string ? string : PluralForms;
};
