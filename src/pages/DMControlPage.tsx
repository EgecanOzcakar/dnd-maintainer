import { useTranslation } from 'react-i18next';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Dices,
  Swords,
  RotateCcw,
  Sparkles,
  Heart,
  Plus,
  Minus,
  Shield,
  Eye,
  Brain,
  BookOpen,
  Users,
  UserPlus,
  UserMinus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { HpDraftInput } from '@/components/HpDraftInput';
import { useClassLabel } from '@/hooks/useClassLabel';
import { getLogger } from '@/lib/logger';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useCharacters } from '@/hooks/useCharacters';
import { useCampaignContext } from '@/hooks/useCampaignContext';
import { usePartyState, useUpdatePartyHP, useRecordCharacterRoll } from '@/hooks/usePartyState';
import { usePartyInitiatives, useUpdatePartyInitiatives } from '@/hooks/usePartyInitiatives';
import { usePartyNpcs, useUpdatePartyNpcs } from '@/hooks/usePartyNpcs';
import { usePartyCharacterStats } from '@/hooks/usePartyCharacterStats';
import { selectPartyMembers, selectRecruitableNpcs } from '@/lib/party';
import type { CharacterSummary } from '@/types/database';
import { CommonImageDisplayer } from '@/components/common/CommonImageDisplayer';
import { useBattleMap } from '@/hooks/useBattleMap';
import { BattleMapView } from '@/components/battle-map/BattleMapView';
import { DisplayModeToggle } from '@/components/battle-map/DisplayModeToggle';
import { toast } from 'sonner';

const logger = getLogger('DMControlPage');

const rollDie = (sides: number) => Math.floor(Math.random() * sides) + 1;

type CheckName = 'perception' | 'wisdom' | 'intelligence';

const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

export default function DMControlPage() {
  const { t: tc } = useTranslation('common');
  const { campaignSlug } = useParams<{ campaignSlug: string }>();
  const { campaignId } = useCampaignContext();

  const targetCampaignId = campaignId || campaignSlug || '';

  const { data: battleMapState } = useBattleMap(targetCampaignId);
  const { data: characters = [] } = useCharacters(targetCampaignId);
  const { data: partyState } = usePartyState(targetCampaignId);
  const { data: partyInitState } = usePartyInitiatives(targetCampaignId);
  const { data: partyNpcIds = [] } = usePartyNpcs(targetCampaignId);
  const updatePartyInitiatives = useUpdatePartyInitiatives();
  const updatePartyHP = useUpdatePartyHP();
  const updatePartyNpcs = useUpdatePartyNpcs();
  const recordCharacterRoll = useRecordCharacterRoll();
  const classLabel = useClassLabel();

  const [confirming, setConfirming] = useState<'heal' | 'reset' | null>(null);

  // The party: all Player Characters plus any NPC the DM has added to it.
  const pcs = selectPartyMembers(characters, partyNpcIds);
  const recruitableNpcs = selectRecruitableNpcs(characters);

  const classLine = (c: Pick<CharacterSummary, 'class' | 'level'>) =>
    c.class
      ? tc('dmControl.classLevel', { class: classLabel(c.class), level: c.level })
      : tc('dmControl.levelOnly', { level: c.level });

  /** Run a DM action; failures are already toasted by the global mutation handler, so just log them. */
  const attempt = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (error) {
      logger.error('DM action failed:', error);
    }
  };

  const toggleNpcInParty = (npcId: string, join: boolean) =>
    attempt(async () => {
      // Send only the delta; the server applies it to the freshly-read list.
      await updatePartyNpcs.mutateAsync({
        campaignId: targetCampaignId,
        ...(join ? { add: npcId } : { remove: npcId }),
      });
      const name = characters.find((c) => c.id === npcId)?.name ?? tc('dmControl.npcFallback');
      toast.success(tc(join ? 'dmControl.joinedParty' : 'dmControl.leftParty', { name }));
    });

  // Fetch Perception, Wisdom, and Intelligence statistics for all PCs
  const { data: partyStats = {} } = usePartyCharacterStats(targetCampaignId, pcs);

  // Generic Dice Roller State
  const [numDice, setNumDice] = useState(1);
  const [modifier, setModifier] = useState(0);
  const [rollHistory, setRollHistory] = useState<{ id: string; formula: string; result: number; rolls: number[] }[]>(
    []
  );

  // Roll Generic Dice
  const handleGenericRoll = (sides: number) => {
    const rolls: number[] = [];
    let total = 0;
    for (let i = 0; i < numDice; i++) {
      const r = rollDie(sides);
      rolls.push(r);
      total += r;
    }
    total += modifier;
    const formula = `${numDice}d${sides}${signed(modifier)}`;
    const newEntry = { id: crypto.randomUUID(), formula, result: total, rolls };
    setRollHistory((prev) => [newEntry, ...prev.slice(0, 9)]);
    toast.success(tc('dmControl.rolledGeneric', { formula, total }));
  };

  // Roll on behalf of a specific PC
  const handleRollForPC = (pc: CharacterSummary) =>
    attempt(async () => {
      const d20 = rollDie(20);
      await recordCharacterRoll.mutateAsync({
        campaignId: targetCampaignId,
        characterId: pc.id,
        roll: { formula: '1d20', total: d20, rolls: [d20], modifier: 0 },
      });
      toast.success(tc('dmControl.rolledD20For', { name: pc.name, total: d20 }));
    });

  const rollCheck = async (pc: CharacterSummary, check: CheckName, mod: number) => {
    const d20 = rollDie(20);
    const total = d20 + mod;
    await recordCharacterRoll.mutateAsync({
      campaignId: targetCampaignId,
      characterId: pc.id,
      roll: {
        formula: `1d20${mod !== 0 ? signed(mod) : ''}`,
        total,
        rolls: [d20],
        modifier: mod,
        label: tc('dmControl.checkLabel', { name: pc.name, check: tc(`dmControl.checkNames.${check}`) }),
      },
    });
    return { d20, total };
  };

  // Roll specific check (Perception, Wisdom, Intelligence) on behalf of a specific PC
  const handleRollCheckForPC = (pc: CharacterSummary, check: CheckName, mod: number) =>
    attempt(async () => {
      const { d20, total } = await rollCheck(pc, check, mod);
      toast.success(
        tc('dmControl.rolledCheckFor', {
          check: tc(`dmControl.checkNames.${check}`),
          name: pc.name,
          total,
          d20,
          mod: signed(mod),
        })
      );
    });

  // Roll batch check for all party characters simultaneously
  const handleBatchRollCheck = (check: CheckName) =>
    attempt(async () => {
      if (!targetCampaignId || pcs.length === 0) {
        toast.error(tc('dmControl.noCharactersToRoll'));
        return;
      }

      const summaries: string[] = [];
      for (const pc of pcs) {
        const pcStat = partyStats[pc.id];
        const mod =
          check === 'perception'
            ? (pcStat?.perceptionBonus ?? 0)
            : check === 'wisdom'
              ? (pcStat?.wisMod ?? 0)
              : (pcStat?.intMod ?? 0);
        const { total } = await rollCheck(pc, check, mod);
        summaries.push(`${pc.name}: ${total}`);
      }

      toast.success(
        tc('dmControl.rolledPartyChecks', { check: tc(`dmControl.checkNames.${check}`), summary: summaries.join(', ') })
      );
    });

  // Roll initiative for the whole party: d20 + each member's initiative modifier
  const handleTriggerInitiatives = () =>
    attempt(async () => {
      if (!targetCampaignId || pcs.length === 0) {
        toast.error(tc('dmControl.noCharactersToRoll'));
        return;
      }

      const initiatives: Record<string, number> = {};
      pcs.forEach((pc) => {
        initiatives[pc.id] = rollDie(20) + (partyStats[pc.id]?.initiativeBonus ?? 0);
      });

      await updatePartyInitiatives.mutateAsync({ campaignId: targetCampaignId, initiatives });
      toast.success(tc('dmControl.initiativesRolled'));
    });

  // Clear / Reset Standalone Initiatives
  const handleResetInitiatives = () =>
    attempt(async () => {
      if (!targetCampaignId) return;
      await updatePartyInitiatives.mutateAsync({ campaignId: targetCampaignId, initiatives: {} });
      toast.info(tc('dmControl.initiativesReset'));
    });

  // Set HP; `current` comes from the optimistic cache, so back-to-back clicks compound.
  const handleAdjustHP = (pcId: string, currentVal: number, maxVal: number, delta: number) =>
    handleSetHP(pcId, Math.max(0, Math.min(maxVal, currentVal + delta)));

  const handleSetHP = (pcId: string, hp: number) =>
    attempt(() => updatePartyHP.mutateAsync({ campaignId: targetCampaignId, hpMap: { [pcId]: hp } }));

  // Full Heal All Characters (members without a max HP are skipped: there's nothing to heal them to)
  const handleHealAllParty = () =>
    attempt(async () => {
      const hpMap: Record<string, number> = {};
      pcs.forEach((pc) => {
        if (pc.hit_points_max != null) hpMap[pc.id] = pc.hit_points_max;
      });
      if (!targetCampaignId || Object.keys(hpMap).length === 0) return;
      await updatePartyHP.mutateAsync({ campaignId: targetCampaignId, hpMap });
      toast.success(tc('dmControl.partyHealed'));
    });

  const initiativesMap = partyInitState?.initiatives ?? partyState?.initiatives ?? {};
  const hpMap = partyState?.hp ?? {};
  const lastRollsMap = partyState?.lastRolls ?? {};

  const hasInitiatives = Object.keys(initiativesMap).length > 0;

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-4 md:space-y-6">
      {/* ── Page Header ────────────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 bg-card border border-primary/30 p-6 rounded-2xl shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <Swords className="size-6 text-primary" />
            <h1 className="text-2xl font-bold text-foreground">{tc('dmControl.title')}</h1>
          </div>
          <p className="text-sm text-muted-foreground mt-1">{tc('dmControl.subtitle')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Button
            onClick={() => setConfirming('heal')}
            variant="outline"
            className="gap-2 text-rose-500 border-rose-500/30 hover:bg-rose-500/10"
          >
            <Heart className="size-4 fill-rose-500/20" /> {tc('dmControl.healAll')}
          </Button>

          <Button onClick={handleTriggerInitiatives} className="gap-2 bg-primary hover:bg-primary/90">
            <Sparkles className="size-4" /> {tc('dmControl.rollInitiative')}
          </Button>

          {hasInitiatives && (
            <Button
              variant="outline"
              onClick={() => setConfirming('reset')}
              className="gap-1.5 text-muted-foreground hover:text-destructive"
            >
              <RotateCcw className="size-4" /> {tc('dmControl.resetInitiatives')}
            </Button>
          )}
        </div>
      </div>

      {/* ── Party HP & Status Management Section ────────────────────────────── */}
      <div className="bg-card border rounded-xl p-6 space-y-6">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <Heart className="size-5 text-rose-500 fill-rose-500/20" />
            <h2 className="text-lg font-bold text-foreground">{tc('dmControl.hpTitle')}</h2>
          </div>
          <span className="text-xs text-muted-foreground font-mono">
            {tc('dmControl.characterCount', { count: pcs.length })}
          </span>
        </div>

        {pcs.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground text-sm">{tc('dmControl.noCharacters')}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {pcs.map((pc) => {
              const maxHp = pc.hit_points_max;
              const lastRoll = lastRollsMap[pc.id];
              if (maxHp == null) {
                return (
                  <div key={pc.id} className="p-4 rounded-xl border bg-muted/20 space-y-1">
                    <div className="font-bold text-base text-foreground">{pc.name}</div>
                    <div className="text-xs text-muted-foreground">{tc('dmControl.noMaxHp')}</div>
                  </div>
                );
              }
              const currentHp = hpMap[pc.id] ?? maxHp;

              const percent = Math.min(100, Math.max(0, Math.round((currentHp / maxHp) * 100)));

              let statusBadge: {
                label: string;
                variant: 'default' | 'secondary' | 'destructive' | 'outline';
                colorClass: string;
              } = {
                label: tc('dmControl.status.healthy'),
                variant: 'default',
                colorClass: 'bg-emerald-600',
              };
              if (currentHp === 0) {
                statusBadge = {
                  label: tc('dmControl.status.unconscious'),
                  variant: 'destructive',
                  colorClass: 'bg-slate-700',
                };
              } else if (percent <= 25) {
                statusBadge = {
                  label: tc('dmControl.status.critical'),
                  variant: 'destructive',
                  colorClass: 'bg-rose-600',
                };
              } else if (percent <= 50) {
                statusBadge = {
                  label: tc('dmControl.status.injured'),
                  variant: 'secondary',
                  colorClass: 'bg-amber-600 text-white',
                };
              }

              const barColor =
                currentHp === 0
                  ? 'bg-slate-500'
                  : percent <= 25
                    ? 'bg-rose-500'
                    : percent <= 50
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';

              return (
                <div key={pc.id} className="p-4 rounded-xl border bg-muted/20 space-y-3">
                  {/* Header: Name, class, AC & status */}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-base text-foreground flex items-center gap-2">
                        {pc.name}
                        {pc.armor_class != null && (
                          <span className="text-xs font-mono px-1.5 py-0.5 rounded bg-muted text-muted-foreground flex items-center gap-1 border">
                            <Shield className="size-3 text-sky-500" /> {tc('dmControl.acLabel', { ac: pc.armor_class })}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">{classLine(pc)}</div>
                    </div>

                    <Badge className={statusBadge.colorClass}>{statusBadge.label}</Badge>
                  </div>

                  {/* HP Progress Bar */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-bold font-mono">
                      <span className="text-muted-foreground">{tc('dmControl.hitPoints')}</span>
                      <span className={currentHp === 0 ? 'text-destructive font-black' : 'text-foreground'}>
                        {tc('dmControl.hpLine', { current: currentHp, max: maxHp, percent })}
                      </span>
                    </div>
                    <div className="h-2.5 w-full bg-muted rounded-full overflow-hidden border">
                      <div
                        className={`h-full transition-all duration-300 ${barColor}`}
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                  </div>

                  {/* HP Action Controls */}
                  <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, -5)}
                      className="h-9 min-w-9 px-2 text-xs text-rose-500 hover:bg-rose-500/10"
                    >
                      -5
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, -1)}
                      className="h-9 min-w-9 px-2 text-xs text-rose-500 hover:bg-rose-500/10"
                    >
                      <Minus className="size-3" /> 1
                    </Button>

                    <div className="w-16">
                      <HpDraftInput
                        value={currentHp}
                        max={maxHp}
                        aria-label={tc('dmControl.setHpFor', { name: pc.name })}
                        onCommit={(hp) => handleSetHP(pc.id, hp)}
                      />
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, 1)}
                      className="h-9 min-w-9 px-2 text-xs text-emerald-600 hover:bg-emerald-500/10"
                    >
                      <Plus className="size-3" /> 1
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, 5)}
                      className="h-9 min-w-9 px-2 text-xs text-emerald-600 hover:bg-emerald-500/10"
                    >
                      +5
                    </Button>

                    <div className="flex items-center gap-1 ml-auto">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, -maxHp)}
                        className="h-8 px-2 text-[11px] text-muted-foreground hover:text-destructive"
                      >
                        {tc('dmControl.zeroHp')}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleAdjustHP(pc.id, currentHp, maxHp, maxHp)}
                        className="h-8 px-2 text-[11px] text-emerald-600 hover:bg-emerald-500/10"
                      >
                        {tc('dmControl.full')}
                      </Button>
                    </div>
                  </div>

                  {/* Character Last Roll & Roll Action */}
                  <div className="border-t pt-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-1.5 text-muted-foreground truncate">
                      <Dices className="size-3 text-indigo-500 shrink-0" />
                      <span className="font-semibold text-[11px]">{tc('dmControl.lastRoll')}</span>
                      {lastRoll ? (
                        <span className="font-mono font-bold text-foreground">
                          {lastRoll.formula} = <span className="text-primary font-black">{lastRoll.total}</span>
                        </span>
                      ) : (
                        <span className="italic text-[11px]">{tc('dmControl.noRollsYet')}</span>
                      )}
                    </div>

                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleRollForPC(pc)}
                      className="h-7 text-[11px] gap-1 border-indigo-500/30 text-indigo-500 hover:bg-indigo-500/10"
                    >
                      <Dices className="size-3" /> {tc('dmControl.rollD20')}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Active Party Initiative Roll Status ────────────────────────────── */}
      <div className="bg-card border rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
            <Swords className="size-5 text-amber-500" /> {tc('dmControl.initiativesTitle')}
          </h2>
          {hasInitiatives ? (
            <Badge variant="default" className="bg-emerald-600">
              {tc('dmControl.liveRolled')}
            </Badge>
          ) : (
            <Badge variant="secondary">{tc('dmControl.noActiveRolls')}</Badge>
          )}
        </div>

        {pcs.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground text-sm">{tc('dmControl.noCharacters')}</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pcs.map((pc) => {
              const init = initiativesMap[pc.id] ?? null;

              return (
                <div key={pc.id} className="flex items-center justify-between p-3 rounded-lg border bg-muted/30">
                  <div>
                    <div className="font-bold text-sm text-foreground">{pc.name}</div>
                    <div className="text-xs text-muted-foreground">{classLine(pc)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] text-muted-foreground uppercase font-bold">
                      {tc('dmControl.initiative')}
                    </div>
                    <div className="text-xl font-extrabold font-mono text-primary">{init !== null ? init : '--'}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Party Perception, Wisdom & Intelligence Checks Console ──────────── */}
      <div className="bg-card border rounded-xl p-6 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-4">
          <div>
            <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
              <Eye className="size-5 text-sky-500" />
              <span>{tc('dmControl.checksTitle')}</span>
            </h2>
            <p className="text-xs text-muted-foreground mt-1">{tc('dmControl.checksHint')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleBatchRollCheck('perception')}
              className="gap-1.5 text-xs text-sky-500 border-sky-500/30 hover:bg-sky-500/10"
            >
              <Eye className="size-3.5" /> {tc('dmControl.rollPerception')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleBatchRollCheck('wisdom')}
              className="gap-1.5 text-xs text-purple-500 border-purple-500/30 hover:bg-purple-500/10"
            >
              <Brain className="size-3.5" /> {tc('dmControl.rollWisdom')}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleBatchRollCheck('intelligence')}
              className="gap-1.5 text-xs text-amber-500 border-amber-500/30 hover:bg-amber-500/10"
            >
              <BookOpen className="size-3.5" /> {tc('dmControl.rollIntelligence')}
            </Button>
          </div>
        </div>

        {pcs.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground text-sm">{tc('dmControl.noCharacters')}</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {pcs.map((pc) => {
              const stat = partyStats[pc.id] || {
                wisScore: 10,
                wisMod: 0,
                intScore: 10,
                intMod: 0,
                initiativeBonus: 0,
                perceptionBonus: 0,
                passivePerception: 10,
                passiveWisdom: 10,
                passiveIntelligence: 10,
                perceptionProficient: false,
                perceptionExpertise: false,
              };

              const perceptionModStr =
                stat.perceptionBonus >= 0 ? `+${stat.perceptionBonus}` : `${stat.perceptionBonus}`;
              const wisModStr = stat.wisMod >= 0 ? `+${stat.wisMod}` : `${stat.wisMod}`;
              const intModStr = stat.intMod >= 0 ? `+${stat.intMod}` : `${stat.intMod}`;

              return (
                <div key={pc.id} className="p-4 rounded-xl border bg-muted/20 space-y-4 shadow-sm">
                  {/* PC Header */}
                  <div className="flex items-center justify-between border-b pb-2">
                    <div>
                      <div className="font-bold text-sm text-foreground">{pc.name}</div>
                      <div className="text-xs text-muted-foreground">{classLine(pc)}</div>
                    </div>
                    {stat.perceptionExpertise ? (
                      <Badge variant="outline" className="text-[10px] text-sky-500 border-sky-500/30 bg-sky-500/10">
                        {tc('dmControl.expertise')}
                      </Badge>
                    ) : stat.perceptionProficient ? (
                      <Badge
                        variant="outline"
                        className="text-[10px] text-emerald-500 border-emerald-500/30 bg-emerald-500/10"
                      >
                        {tc('dmControl.proficient')}
                      </Badge>
                    ) : null}
                  </div>

                  {/* 3 Checks Grid */}
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {/* Perception Box */}
                    <div className="p-2 rounded-lg bg-sky-500/10 border border-sky-500/20 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400 flex items-center justify-center gap-1">
                        <Eye className="size-3" /> {tc('dmControl.perc')}
                      </div>
                      <div
                        className="text-lg font-black font-mono text-sky-600 dark:text-sky-400"
                        title={tc('dmControl.passivePerception')}
                      >
                        {stat.passivePerception}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {tc('dmControl.mod')} <span className="font-bold text-foreground">{perceptionModStr}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRollCheckForPC(pc, 'perception', stat.perceptionBonus)}
                        className="h-6 w-full text-[10px] px-1 gap-1 text-sky-600 dark:text-sky-400 hover:bg-sky-500/20"
                      >
                        <Dices className="size-2.5" /> {tc('dmControl.roll')}
                      </Button>
                    </div>

                    {/* Wisdom Box */}
                    <div className="p-2 rounded-lg bg-purple-500/10 border border-purple-500/20 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400 flex items-center justify-center gap-1">
                        <Brain className="size-3" /> {tc('dmControl.wis')}
                      </div>
                      <div
                        className="text-lg font-black font-mono text-purple-600 dark:text-purple-400"
                        title={tc('dmControl.passiveWisdom')}
                      >
                        {stat.passiveWisdom}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {tc('dmControl.mod')} <span className="font-bold text-foreground">{wisModStr}</span> (
                        {stat.wisScore})
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRollCheckForPC(pc, 'wisdom', stat.wisMod)}
                        className="h-6 w-full text-[10px] px-1 gap-1 text-purple-600 dark:text-purple-400 hover:bg-purple-500/20"
                      >
                        <Dices className="size-2.5" /> {tc('dmControl.roll')}
                      </Button>
                    </div>

                    {/* Intelligence Box */}
                    <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/20 space-y-1">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center justify-center gap-1">
                        <BookOpen className="size-3" /> {tc('dmControl.int')}
                      </div>
                      <div
                        className="text-lg font-black font-mono text-amber-600 dark:text-amber-400"
                        title={tc('dmControl.passiveIntelligence')}
                      >
                        {stat.passiveIntelligence}
                      </div>
                      <div className="text-[10px] font-mono text-muted-foreground">
                        {tc('dmControl.mod')} <span className="font-bold text-foreground">{intModStr}</span> (
                        {stat.intScore})
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleRollCheckForPC(pc, 'intelligence', stat.intMod)}
                        className="h-6 w-full text-[10px] px-1 gap-1 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20"
                      >
                        <Dices className="size-2.5" /> {tc('dmControl.roll')}
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Generic DM Dice Roller ─────────────────────────────────────────── */}
      <div className="bg-card border rounded-xl p-6 space-y-6">
        <div className="border-b pb-3">
          <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
            <Dices className="size-5 text-indigo-500" /> {tc('dmControl.genericTitle')}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{tc('dmControl.genericHint')}</p>
        </div>

        {/* Dice Selector Bar */}
        <div className="flex flex-wrap gap-2">
          {[4, 6, 8, 10, 12, 20, 100].map((sides) => (
            <Button
              key={sides}
              variant="outline"
              onClick={() => handleGenericRoll(sides)}
              className="flex-1 min-w-[70px] h-12 text-sm font-bold hover:border-primary hover:text-primary"
            >{`d${sides}`}</Button>
          ))}
        </div>

        {/* Dice Controls */}
        <div className="flex items-center gap-4 max-w-sm">
          <div className="flex-1">
            <label className="text-xs font-semibold text-muted-foreground block mb-1">
              {tc('dmControl.numberOfDice')}
            </label>
            <Input
              type="number"
              min="1"
              max="20"
              value={numDice}
              onChange={(e) => setNumDice(Math.max(1, parseInt(e.target.value, 10) || 1))}
            />
          </div>
          <div className="flex-1">
            <label className="text-xs font-semibold text-muted-foreground block mb-1">{tc('dmControl.modifier')}</label>
            <Input type="number" value={modifier} onChange={(e) => setModifier(parseInt(e.target.value, 10) || 0)} />
          </div>
        </div>

        {/* Recent DM Roll History */}
        {rollHistory.length > 0 && (
          <div className="pt-2">
            <h3 className="text-xs font-bold text-muted-foreground mb-2">{tc('dmControl.recentRolls')}</h3>
            <div className="flex flex-wrap gap-2">
              {rollHistory.map((roll) => (
                <div
                  key={roll.id}
                  className="bg-muted px-3 py-1.5 rounded-md text-xs font-mono flex items-center gap-2"
                >
                  <span className="text-muted-foreground">{roll.formula}:</span>
                  <span className="font-bold text-primary text-sm">{roll.result}</span>
                  <span className="text-[10px] text-muted-foreground">({roll.rolls.join(', ')})</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <Dialog open={confirming !== null} onOpenChange={(open) => !open && setConfirming(null)}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>
              {confirming === 'heal' ? tc('dmControl.confirmHealTitle') : tc('dmControl.confirmResetTitle')}
            </DialogTitle>
            <DialogDescription>
              {confirming === 'heal' ? tc('dmControl.confirmHeal') : tc('dmControl.confirmReset')}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(null)}>
              {tc('buttons.cancel')}
            </Button>
            <Button
              onClick={() => {
                if (confirming === 'heal') handleHealAllParty();
                else handleResetInitiatives();
                setConfirming(null);
              }}
            >
              {confirming === 'heal' ? tc('dmControl.healAll') : tc('dmControl.resetInitiatives')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* ── Party Roster: add / remove NPC companions ──────────────────────── */}
      <div className="bg-card border rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b pb-3">
          <div className="flex items-center gap-2">
            <Users className="size-5 text-purple-500" />
            <h2 className="text-lg font-bold text-foreground">{tc('dmControl.rosterTitle')}</h2>
          </div>
          <span className="text-xs text-muted-foreground font-mono">
            {tc('dmControl.rosterCount', { pcs: pcs.length, count: partyNpcIds.length })}
          </span>
        </div>

        <p className="text-xs text-muted-foreground">{tc('dmControl.rosterHint')}</p>

        {recruitableNpcs.length === 0 ? (
          <div className="text-center py-6 text-muted-foreground text-sm">{tc('dmControl.noNpcs')}</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {recruitableNpcs.map((npc) => {
              const inParty = partyNpcIds.includes(npc.id);
              return (
                <div
                  key={npc.id}
                  className={`flex items-center justify-between gap-2 p-3 rounded-lg border ${
                    inParty ? 'bg-purple-500/10 border-purple-500/30' : 'bg-muted/30'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-foreground truncate">{npc.name}</div>
                    <div className="text-xs text-muted-foreground truncate">{classLine(npc)}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={updatePartyNpcs.isPending}
                    onClick={() => toggleNpcInParty(npc.id, !inParty)}
                    className={`h-8 shrink-0 gap-1.5 text-xs ${
                      inParty
                        ? 'text-muted-foreground hover:text-destructive'
                        : 'text-purple-500 border-purple-500/30 hover:bg-purple-500/10'
                    }`}
                  >
                    {inParty ? (
                      <>
                        <UserMinus className="size-3.5" /> {tc('dmControl.remove')}
                      </>
                    ) : (
                      <>
                        <UserPlus className="size-3.5" /> {tc('dmControl.addToParty')}
                      </>
                    )}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── DM Broadcast Scene: Common Image Displayer or Live Battle Map ──── */}
      <div className="space-y-3">
        <div className="flex justify-end">
          <DisplayModeToggle campaignId={targetCampaignId} />
        </div>
        {battleMapState?.displayMode === 'map' ? (
          <BattleMapView campaignId={targetCampaignId} />
        ) : (
          <CommonImageDisplayer campaignId={targetCampaignId} />
        )}
      </div>
    </div>
  );
}
