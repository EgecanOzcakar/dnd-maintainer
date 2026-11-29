import { parseIntOrDefault, todayLocal } from '@/lib/utils';
import { supabase } from '@/lib/supabase';
import { SHARED_LIST_QUERY } from '@/lib/query-options';
import { useSessions } from '@/hooks/useSessions';
import { useCampaignContext } from '@/hooks/useCampaignContext';
import { usePageTitle } from '@/hooks/usePageTitle';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, BookOpen, Calendar, ChevronRight, Plus, Search, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ValidationError } from '@/components/ui/validation-error';

export default function SessionList() {
  const { t } = useTranslation('common');
  const { campaignSlug } = useParams<{ campaignSlug: string }>();
  const { campaignId } = useCampaignContext();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [showNewSessionForm, setShowNewSessionForm] = useState(false);
  const [newSession, setNewSession] = useState({
    name: '',
    session_number: 1,
    date: todayLocal(),
  });
  const [titleError, setTitleError] = useState<string>('');

  usePageTitle(t('sessions.title'));

  // Fetch sessions
  const { data: sessions = [], isLoading, error } = useSessions(campaignId!);

  // Fetch total XP awarded
  const { data: totalXp = 0 } = useQuery({
    queryKey: ['sessions-xp', campaignId],
    queryFn: async () => {
      if (!campaignId) return 0;
      const { data, error } = await supabase
        .from('sessions')
        .select('experience_awarded')
        .eq('campaign_id', campaignId);

      if (error) throw error;
      return data.reduce((sum, session) => sum + (session.experience_awarded || 0), 0);
    },
    enabled: !!campaignId,
    ...SHARED_LIST_QUERY,
  });

  // Create session mutation
  const createSessionMutation = useMutation({
    mutationFn: async (session: typeof newSession) => {
      if (!campaignId) throw new Error('Campaign ID is required');

      const { data, error } = await supabase
        .from('sessions')
        .insert([
          {
            campaign_id: campaignId,
            name: session.name,
            session_number: session.session_number,
            date: session.date,
          },
        ])
        .select();

      if (error) throw error;
      return data[0];
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['sessions', campaignId] });
      queryClient.invalidateQueries({ queryKey: ['sessions-xp', campaignId] });
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
      setShowNewSessionForm(false);
      setTitleError('');
      setNewSession({
        name: '',
        session_number: Math.max(...sessions.map((s) => s.session_number), 0) + 1,
        date: todayLocal(),
      });
      if (data?.slug) {
        navigate(`/campaign/${campaignSlug}/session/${data.slug}`);
      } else {
        toast.error(t('errors.missingSlug'));
      }
    },
  });

  const openNewSessionForm = () => {
    // Seed the next number so the DM doesn't have to count.
    setNewSession({
      name: '',
      session_number: Math.max(...sessions.map((s) => s.session_number), 0) + 1,
      date: todayLocal(),
    });
    setTitleError('');
    setShowNewSessionForm(true);
  };

  const handleCreateSession = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSession.name.trim()) {
      setTitleError(t('validation.titleRequired'));
      return;
    }
    createSessionMutation.mutate(newSession);
  };

  const sortedSessions = useMemo(() => [...sessions].sort((a, b) => a.session_number - b.session_number), [sessions]);

  const filteredSessions = sortedSessions.filter((session) =>
    searchTerm.trim() === '' ? true : session.name?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const formatDate = (dateString: string) => {
    const date = new Date(dateString + 'T00:00:00');
    return date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  };

  if (error) {
    return (
      <div className="min-h-screen bg-background p-8">
        <div className="max-w-4xl mx-auto">
          <div className="rounded-lg bg-destructive/10 border border-destructive/30 p-4 text-destructive flex items-start gap-3">
            <AlertCircle className="size-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">{t('sessions.errorLoadingSessions')}</p>
              <p className="text-sm">{String(error)}</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="bg-muted/50 border-b border-border">
        <div className="max-w-4xl mx-auto px-8 py-8">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between mb-6 gap-3">
            <div>
              <h1 className="hidden md:flex text-4xl font-bold text-foreground items-center gap-3">
                <Calendar className="size-10 text-primary" />
                {t('sessions.title')}
              </h1>
              <p className="text-muted-foreground md:mt-2">
                {t('sessions.subtitle', { count: sessions.length, xp: totalXp })}
              </p>
            </div>
            <button
              onClick={openNewSessionForm}
              className="self-start md:self-auto flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-bold py-3 px-6 rounded-lg transition-colors shadow-lg hover:shadow-md"
            >
              <Plus className="size-5" />
              {t('sessions.logNewSession')}
            </button>
          </div>

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-3 top-3 size-5 text-muted-foreground" />
            <input
              type="text"
              placeholder={t('sessions.searchPlaceholder')}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full bg-muted border border-border rounded-lg pl-10 pr-4 py-2 text-foreground placeholder:text-muted-foreground outline-none focus:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </div>
        </div>
      </div>

      {/* New Session Modal */}
      <Dialog
        open={showNewSessionForm}
        onOpenChange={(open) => {
          setShowNewSessionForm(open);
          if (!open) setTitleError('');
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl">{t('sessions.logNewSession')}</DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateSession} className="space-y-4">
            <div>
              <label htmlFor="new-session-title" className="block text-foreground font-semibold mb-2">
                {t('sessions.sessionTitle')}
              </label>
              <div className="flex flex-col gap-1">
                <input
                  id="new-session-title"
                  type="text"
                  value={newSession.name}
                  onChange={(e) => {
                    setTitleError('');
                    setNewSession({ ...newSession, name: e.target.value });
                  }}
                  placeholder={t('sessions.placeholderTitle')}
                  className="w-full bg-muted border border-border rounded-lg px-4 py-2 text-foreground placeholder:text-muted-foreground outline-none focus:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                />
                <ValidationError message={titleError} />
              </div>
            </div>

            <div>
              <label htmlFor="new-session-number" className="block text-foreground font-semibold mb-2">
                {t('sessions.sessionNumber')}
              </label>
              <input
                id="new-session-number"
                type="number"
                value={newSession.session_number}
                onChange={(e) =>
                  setNewSession({
                    ...newSession,
                    session_number: parseIntOrDefault(e.target.value, 1),
                  })
                }
                className="w-full bg-muted border border-border rounded-lg px-4 py-2 text-foreground outline-none focus:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                min="1"
              />
            </div>

            <div>
              <label htmlFor="new-session-date" className="block text-foreground font-semibold mb-2">
                {t('sessions.sessionDate')}
              </label>
              <input
                id="new-session-date"
                type="date"
                value={newSession.date}
                onChange={(e) => setNewSession({ ...newSession, date: e.target.value })}
                className="w-full bg-muted border border-border rounded-lg px-4 py-2 text-foreground outline-none focus:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>

            <div className="flex gap-3 pt-4">
              <Button type="submit" className="flex-1" pending={createSessionMutation.isPending}>
                {createSessionMutation.isPending ? t('buttons.creating') : t('buttons.create')}
              </Button>
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => {
                  setShowNewSessionForm(false);
                  setTitleError('');
                }}
              >
                {t('buttons.cancel')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Main Content */}
      <div className="max-w-4xl mx-auto px-4 md:px-8 py-6">
        {isLoading ? (
          <div className="text-center py-12">
            <div className="inline-block animate-spin">
              <Calendar className="size-8 text-primary" />
            </div>
            <p className="text-muted-foreground mt-4">{t('sessions.loadingSessions')}</p>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="text-center py-24 bg-card/50 rounded-lg border border-border p-12">
            <BookOpen className="size-16 text-muted-foreground/50 mx-auto mb-4" />
            <h3 className="text-2xl font-bold text-foreground mb-2">
              {sessions.length === 0 ? t('sessions.noSessionsYet') : t('sessions.noSessionsMatch')}
            </h3>
            <p className="text-muted-foreground mb-6">
              {sessions.length === 0 ? t('sessions.noSessionsDescription') : t('sessions.noSessionsMatchDescription')}
            </p>
            {sessions.length === 0 && (
              <button
                onClick={openNewSessionForm}
                className="inline-flex items-center gap-2 bg-primary hover:bg-primary/90 text-primary-foreground font-bold py-3 px-6 rounded-lg transition-colors"
              >
                <Plus className="size-5" />
                {t('buttons.logFirstSession')}
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {filteredSessions.map((session) => (
              <Link
                key={session.id}
                to={`/campaign/${campaignSlug}/session/${session.slug}`}
                className="group flex items-center gap-4 bg-card border border-border hover:border-ring rounded-lg px-4 py-3 transition-all outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="shrink-0 w-10 text-center text-2xl font-bold text-primary">
                  <span className="sr-only">{t('sessions.sessionLabel', { number: session.session_number })}</span>
                  <span aria-hidden>{session.session_number}</span>
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-base font-bold text-foreground group-hover:text-primary transition-colors">
                    {session.name}
                  </h3>
                  {session.summary && <p className="truncate text-sm text-muted-foreground">{session.summary}</p>}
                </div>
                <div className="shrink-0 text-right text-sm text-muted-foreground">
                  <p className="flex items-center justify-end gap-1.5">
                    <Calendar className="size-3.5" />
                    {session.date ? formatDate(session.date) : t('sessions.noDate')}
                  </p>
                  {session.experience_awarded > 0 && (
                    <p className="flex items-center justify-end gap-1.5">
                      <Zap className="size-3.5 text-primary" />
                      {t('sessions.xpAmount', { amount: session.experience_awarded })}
                    </p>
                  )}
                </div>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground/50 group-hover:text-primary transition-colors" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
