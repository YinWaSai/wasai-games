/**
 * 网盘 / 下载渠道配置
 *
 * 新增一个网盘：往下面数组里加一条就行，name 和 color 会用在详情页的下载按钮上。
 * 然后在游戏的 markdown 里写 disk: 你定义的 key。
 */
export interface Netdisk {
  key: string;
  name: string;
  color: string;
  /** 可选提示，比如「需提取码」「需登录」 */
  note?: string;
}

export const NETDISKS: Netdisk[] = [
  { key: 'baidu', name: '百度网盘', color: '#2b6de5' },
  { key: 'quark', name: '夸克网盘', color: '#3d7bff' },
  { key: 'aliyun', name: '阿里云盘', color: '#5f5bf5' },
  { key: '123pan', name: '123 云盘', color: '#2f80ed' },
  { key: 'lanzou', name: '蓝奏云', color: '#3b9eff' },
  { key: 'xunlei', name: '迅雷云盘', color: '#1a9cf7' },
  { key: 'onedrive', name: 'OneDrive', color: '#0b6bcb' },
  { key: 'gdrive', name: 'Google Drive', color: '#1a73e8' },
  { key: 'mega', name: 'MEGA', color: '#d9272e' },
  { key: 'github', name: 'GitHub', color: '#57606a' },
  { key: 'official', name: '官方下载', color: '#16a34a' },
  { key: 'other', name: '其他渠道', color: '#6b7280' },
];

const MAP = new Map(NETDISKS.map((d) => [d.key, d]));

/**
 * 把 markdown 里的 disk key 解析成颜色和名称。
 * key 写错了会在构建时打印警告，不会让构建失败。
 */
export function resolveDisk(key?: string, fallbackName?: string): Netdisk {
  if (key) {
    const hit = MAP.get(key);
    if (hit) return hit;
    console.warn(
      `[netdisks] 未定义的网盘 key: "${key}"，请在 src/config/netdisks.ts 里补充。已回退为灰色样式。`
    );
    return { key, name: fallbackName || key, color: '#6b7280' };
  }
  return { key: 'other', name: fallbackName || '下载', color: '#6b7280' };
}

export const NETDISK_KEYS = NETDISKS.map((d) => d.key);
