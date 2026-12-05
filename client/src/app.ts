// Shared registry so UI modules can reach the game modes without circular imports.
import type { World } from './engine/world.ts';
import type { FX } from './engine/fx.ts';
import type { Village } from './village.ts';
import type { BattleStart } from './battle.ts';

export const app = {
  world: null as unknown as World,
  fx: null as unknown as FX,
  village: null as unknown as Village,
  mode: 'auth' as 'auth' | 'village' | 'battle',
  findMatch: async () => {},
  practice: async (_mode: 'bot' | 'self', _core?: number) => {},
  friendly: async (_o: { username?: string; challengeId?: string }) => {},
  watchReplay: async (_idOrData: string | BattleStart) => {},
  goHome: () => {},
  logout: () => {},
  refreshHud: () => {},
  openChat: (_channel?: string) => {},
  openBuild: () => {},
  showFps: localStorage.getItem('ms.fps') === '1',
};
