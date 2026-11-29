import type { GrantBundle } from '@/types/sources';
import type { ResolvedResourcePool } from '@/types/resolved';
import type { PsionicDieSize } from '@/types/grants';
import type { AbilityKey } from '@/lib/dnd-helpers';
import { collectGrantsByType, getClassLevel } from '@/lib/resolver/helpers';
import { getProficiencyBonus } from '@/lib/dnd-helpers';
import { getLogger } from '@/lib/logger';

const logger = getLogger('resolver');

/** Highest-minLevel step whose threshold `level` satisfies wins (order-independent); 0 if none. */
function stepValueForLevel(
  steps: readonly { readonly minLevel: number; readonly value: number }[],
  level: number
): number {
  let bestMin = -1;
  let value = 0;
  for (const step of steps) {
    if (level >= step.minLevel && step.minLevel > bestMin) {
      bestMin = step.minLevel;
      value = step.value;
    }
  }
  return value;
}

export function resolveResourcePools(
  bundles: readonly GrantBundle[],
  abilities?: Readonly<Record<AbilityKey, { readonly modifier: number }>>
): readonly ResolvedResourcePool[] {
  const pools: ResolvedResourcePool[] = [];
  for (const { grant, source } of collectGrantsByType(bundles, 'resource-pool')) {
    const { max: maxSpec } = grant;
    let max: number;
    if (maxSpec.mode === 'fixed') {
      max = maxSpec.value;
    } else if (maxSpec.mode === 'ability-mod') {
      max = Math.max(maxSpec.min ?? 1, abilities?.[maxSpec.ability].modifier ?? 0);
    } else {
      // class-level, level-steps, and proficiency-bonus all key off the character's level in the named class.
      const level = getClassLevel(bundles, maxSpec.classId);
      if (level === 0) {
        logger.warn(
          `resource-pool "${grant.poolId}" declares classId "${maxSpec.classId}" but no bundles for that class were found — max will be 0`
        );
      }
      if (maxSpec.mode === 'level-steps') {
        max = stepValueForLevel(maxSpec.steps, level);
      } else if (maxSpec.mode === 'proficiency-bonus') {
        // PB derived from the class level (correct for single-class characters).
        max = level === 0 ? 0 : getProficiencyBonus(level);
      } else if (maxSpec.mode === 'class-level') {
        max = level;
      } else if (maxSpec.mode === 'class-level-plus') {
        // e.g. Healing Light = 1 + Warlock level. Clamp at 0 (negative offset is unusual but allowed).
        const abilityMod = maxSpec.addAbility ? (abilities?.[maxSpec.addAbility].modifier ?? 0) : 0;
        max = Math.max(0, level * (maxSpec.perLevel ?? 1) + maxSpec.offset + abilityMod);
      } else {
        const _exhaustive: never = maxSpec;
        throw new Error(`Unhandled resource-pool max mode: ${JSON.stringify(_exhaustive)}`);
      }
    }

    // Optional die-size scaling (e.g. Psionic Energy d6→d12). Keys on the same class as `max`;
    // a `fixed`-max pool has no class to key on, so dieSizeSteps cannot be resolved there.
    let dieSize: PsionicDieSize | undefined;
    if (grant.dieSizeSteps) {
      if (grant.max.mode === 'fixed' || grant.max.mode === 'ability-mod') {
        logger.warn(
          `resource-pool "${grant.poolId}" declares dieSizeSteps with a fixed or ability-mod max — there is no class level to key the die size on, so dieSize is dropped`
        );
      } else {
        const dieLevel = getClassLevel(bundles, grant.max.classId);
        const resolved = stepValueForLevel(
          grant.dieSizeSteps.map((step) => ({ minLevel: step.minLevel, value: step.dieSize })),
          dieLevel
        );
        if (resolved !== 0) dieSize = resolved as PsionicDieSize;
      }
    }

    const pool = {
      poolId: grant.poolId,
      max,
      regen: grant.regen,
      source,
      ...(dieSize !== undefined ? { dieSize } : {}),
    };
    // A later grant of the same pool upgrades it in place (Font of Inspiration: Bardic Inspiration → Short Rest).
    const existing = pools.findIndex((p) => p.poolId === grant.poolId);
    if (existing >= 0) pools[existing] = pool;
    else pools.push(pool);
  }
  return pools;
}
