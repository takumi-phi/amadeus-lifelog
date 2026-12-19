// 演出・表示の調整値。演出は Amadeus と同じ値（色だけ琥珀）
export const SPLASH = {
  enabled: true,           // A-UI-01 起動タイトル演出（タップ・キーでスキップ可）
  ms: 1900,
  oncePerLaunch: true,     // アプリを開くたびに1回。開いている間の再読込では出さない（sessionStorage）
};
export const BRANCH = {    // A-UI-02 Branch Resolve
  fadeMs: 320,
  scale: 1.08,
  enterMs: 400,
};
export const DAY_START = 4;      // 生活日の区切り（時）の既定。設定で変えられる
export const TIMELINE_DAYS = 14; // TIMELINE に一度に並べる日数
