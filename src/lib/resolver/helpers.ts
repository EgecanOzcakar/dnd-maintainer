import type { Grant } from '@/types/grants';
import type { GrantBundle, SourceTag } from '@/types/sources';
import type { ClassId } from '@/lib/dnd-helpers';

export type TaggedGrant<G extends Grant> = {
  readonly grant: G;
  readonly source: SourceTag;
};

// Counts class-origin bundles; relies on collectBundles emitting one per class level.
export function getClassLevel(bundles: readonly GrantBundle[], classId: ClassId): number {
  // Count distinct levels, not bundles: a chosen fighting style or damage type is expanded into an
  // extra bundle that reuses its granting level's source tag, and must not read as another level.
  const levels = new Set<number>();
  for (const { source } of bundles) {
    if (source.origin === 'class' && source.id === classId) levels.add(source.level);
  }
  return levels.size;
}

type GrantByType = { [G in Grant as G['type']]: G };

export function collectGrantsByType<T extends Grant['type']>(
  bundles: readonly GrantBundle[],
  type: T
): readonly { grant: GrantByType[T]; source: SourceTag }[] {
  const result: { grant: GrantByType[T]; source: SourceTag }[] = [];
  for (const bundle of bundles) {
    for (const grant of bundle.grants) {
      if (grant.type === type) {
        result.push({ grant: grant as GrantByType[T], source: bundle.source });
      }
    }
  }
  return result;
}
