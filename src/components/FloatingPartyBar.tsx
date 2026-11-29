import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePartyState } from '@/hooks/usePartyState';
import { usePartyInitiatives } from '@/hooks/usePartyInitiatives';
import { usePartyNpcs } from '@/hooks/usePartyNpcs';
import { useCharacters } from '@/hooks/useCharacters';
import { selectPartyMembers } from '@/lib/party';
import { ChevronDown, Swords, Shield, Heart, Dices } from 'lucide-react';
import { useClassLabel } from '@/hooks/useClassLabel';
import { Badge } from '@/components/ui/badge';

const STORAGE_KEY = 'dnd_party_bar_open';

interface FloatingPartyBarProps {
  campaignId: string;
  currentCharacterId?: string;
}

export function FloatingPartyBar({ campaignId, currentCharacterId }: FloatingPartyBarProps) {
  const { t: tc } = useTranslation('common');
  const { data: partyState } = usePartyState(campaignId);
  const { data: partyInitState } = usePartyInitiatives(campaignId);
  const { data: partyNpcIds = [] } = usePartyNpcs(campaignId);
  const { data: characters = [] } = useCharacters(campaignId);
  const classLabel = useClassLabel();
  // null = the viewer hasn't chosen: a one-line header on phones, expanded on desktop.
  const [choice, setChoice] = useState<boolean | null>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      return stored === null ? null : stored === '1';
    } catch {
      return null;
    }
  });
  const isDesktop = typeof window.matchMedia === 'function' ? window.matchMedia('(min-width: 768px)').matches : true;
  const open = choice ?? isDesktop;
  const toggle = () => {
    setChoice(!open);
    try {
      localStorage.setItem(STORAGE_KEY, open ? '0' : '1');
    } catch {
      // best-effort persistence only
    }
  };

  // Player Characters plus any NPC the DM has added to the party.
  const pcs = selectPartyMembers(characters, partyNpcIds);

  const hasParty = pcs.length > 0;

  // Sticky elements further down the page (the sheet's tab bar) sit below the bar via this variable.
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty('--party-bar-h', `${el.offsetHeight}px`));
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--party-bar-h');
    };
  }, [hasParty]);

  if (!hasParty) return null;

  const initiativesMap = partyInitState?.initiatives ?? partyState?.initiatives ?? {};
  const hpMap = partyState?.hp ?? {};
  const lastRollsMap = partyState?.lastRolls ?? {};

  // Build PC list with initiative scores, HP/Status info, and last rolled dice
  const pcList = pcs.map((pc) => {
    const initiative = initiativesMap[pc.id] ?? null;
    const conditions = pc.conditions ?? [];
    const maxHp = pc.hit_points_max;
    const currentHp = maxHp != null ? (hpMap[pc.id] ?? maxHp) : null;
    const lastRoll = lastRollsMap[pc.id] ?? null;

    return {
      pc,
      initiative,
      currentHp,
      maxHp,
      lastRoll,
      conditions,
      isCurrent: pc.id === currentCharacterId,
    };
  });

  // Sort: highest initiative first, then alphabetical by name
  pcList.sort((a, b) => {
    if (a.initiative !== null && b.initiative !== null) return b.initiative - a.initiative;
    if (a.initiative !== null) return -1;
    if (b.initiative !== null) return 1;
    return a.pc.name.localeCompare(b.pc.name);
  });

  return (
    <div
      ref={barRef}
      className="sticky top-14 md:top-0 z-20 bg-background/95 backdrop-blur-md border-b border-border/80 px-4 py-2 shadow-sm transition-all"
    >
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row md:items-stretch justify-between gap-3">
        {/* Left Title Label - Fixed Width to Keep Grid Vertical Start Aligned */}
        <div className="flex items-center gap-2 shrink-0 whitespace-nowrap md:w-40">
          <Swords className="size-4 text-primary" />
          <span className="text-xs font-extrabold uppercase tracking-wider text-foreground">
            {tc('partyTracker.barTitle')}
          </span>
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-label={tc('partyTracker.toggle')}
            className="ml-auto md:ml-0 -my-2 p-3 md:p-1 text-muted-foreground hover:text-foreground"
          >
            <ChevronDown className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>

        {/* Strictly Aligned 6-Column Grid Layout */}
        <div
          className={`${choice === null ? 'hidden md:grid' : open ? 'grid' : 'hidden'} grid-cols-2 sm:grid-cols-3 md:grid-cols-6 grid-flow-row auto-cols-fr gap-2 w-full min-w-0 flex-1`}
        >
          {pcList.map(({ pc, initiative, currentHp, maxHp, lastRoll, conditions, isCurrent }) => {
            const hasConditions = conditions.length > 0;
            const isLowHp = currentHp !== null && maxHp !== null && currentHp <= maxHp * 0.25;

            return (
              <div
                key={pc.id}
                className={`px-2 py-1.5 rounded-lg border text-xs flex flex-col gap-1 w-full min-w-0 transition-all ${
                  isCurrent
                    ? 'bg-primary/10 border-primary font-semibold ring-1 ring-primary/40'
                    : 'bg-card/80 border-border hover:bg-muted/50'
                }`}
              >
                {/* Header: Name, Role/Level, & Current Indicator */}
                <div className="flex flex-col min-w-0 w-full">
                  <div className="flex items-center justify-between gap-1 w-full">
                    <span className="font-bold text-xs truncate text-foreground min-w-0 flex-1" title={pc.name}>
                      {pc.name}
                    </span>
                    {isCurrent ? (
                      <span className="text-[9px] font-extrabold px-1 rounded bg-primary text-primary-foreground leading-none py-0.5 shrink-0">
                        {tc('partyTracker.you').toUpperCase()}
                      </span>
                    ) : (
                      pc.character_type === 'npc' && (
                        <span className="text-[9px] font-extrabold px-1 rounded bg-purple-600 text-white leading-none py-0.5 shrink-0">
                          {tc('partyTracker.npc')}
                        </span>
                      )
                    )}
                  </div>
                  <div className="text-[10px] text-muted-foreground truncate w-full">
                    {pc.class
                      ? tc('dmControl.classLevel', { class: classLabel(pc.class), level: pc.level })
                      : tc('dmControl.levelOnly', { level: pc.level })}
                  </div>
                </div>

                {/* One line of stats; a last roll and conditions only take space when there are any */}
                <div className="flex flex-wrap items-center gap-1 font-mono text-[11px] w-full">
                  <span
                    className="flex items-center gap-1 px-1 py-0.5 rounded bg-primary/10 text-primary border border-primary/20"
                    title={tc('partyTracker.initiativeScore')}
                  >
                    <span className="text-[9px] uppercase font-sans font-bold text-muted-foreground">
                      {tc('partyTracker.init')}
                    </span>
                    <span className="font-black text-xs">{initiative !== null ? initiative : '--'}</span>
                  </span>

                  {pc.armor_class != null && (
                    <span
                      className="flex items-center gap-1 px-1 py-0.5 rounded bg-muted/60 text-muted-foreground"
                      title={tc('partyTracker.armorClass')}
                    >
                      <Shield className="size-3 text-sky-500 shrink-0" />
                      <span className="font-bold">{pc.armor_class}</span>
                    </span>
                  )}

                  {maxHp != null && (
                    <span
                      className={`flex items-center gap-1 px-1 py-0.5 rounded border ${
                        isLowHp
                          ? 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                          : 'bg-muted/60 text-muted-foreground border-transparent'
                      }`}
                      title={tc('partyTracker.hitPoints')}
                    >
                      <Heart
                        className={`size-3 ${isLowHp ? 'text-rose-600 fill-rose-600' : 'text-rose-500 fill-rose-500/20'} shrink-0`}
                      />
                      <span className="font-bold text-[10px]">
                        {tc('partyTracker.hpValue', { current: currentHp ?? maxHp, max: maxHp })}
                      </span>
                    </span>
                  )}

                  {lastRoll && (
                    <span
                      className="flex items-center gap-1 px-1 py-0.5 rounded bg-indigo-500/10 text-indigo-500 border border-indigo-500/20"
                      title={tc('partyTracker.lastRoll', {
                        formula: lastRoll.formula,
                        total: lastRoll.total,
                        rolls: lastRoll.rolls.join(', '),
                      })}
                    >
                      <Dices className="size-3 shrink-0" />
                      <span className="font-black text-xs">{lastRoll.total}</span>
                    </span>
                  )}

                  {hasConditions &&
                    conditions.map((cond) => (
                      <Badge key={cond} variant="destructive" className="text-[8px] py-0 px-1 capitalize leading-tight">
                        {cond}
                      </Badge>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
