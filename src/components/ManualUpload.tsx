import { useMemo, useState } from 'react';
import { FileUp, Save } from 'lucide-react';
import { chordsUsed } from '@shared/music/chordTokens.ts';
import { TUNINGS } from '@shared/music/theory.ts';
import { parseTab } from '@shared/song/parse.ts';
import { DIFFICULTIES } from '@shared/song/request.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { syncDoc } from '../lib/songView.ts';
import { errorMessage, supabase } from '../lib/supabase.ts';
import { ChordStrip } from './ChordDiagram.tsx';
import { Alert, Badge, Button, Card, Field, Input, Select, TextArea } from './ui.tsx';

const EXAMPLE = `[Verse]
G              D
Write your chords above the words
Em             C
like this, and TabForge does the rest

[Chorus]
C        G        D
Section headers in square brackets`;

export function ManualUpload({ onCreated }: { onCreated: (songId: string) => void }) {
  const { user, profile } = useAuth();
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [tuning, setTuning] = useState('Standard');
  const [difficulty, setDifficulty] = useState('Intermediate');
  const [genre, setGenre] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed = useMemo(() => (content.trim() ? parseTab(content, title || 'Untitled') : null), [content, title]);
  const chords = useMemo(() => chordsUsed(content), [content]);

  async function pickFile(file: File) {
    if (file.size > 512 * 1024) {
      setError('That file is too large for a tab (max 512 KB).');
      return;
    }
    const text = await file.text();
    setContent(text.replace(/\r\n/g, '\n'));
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '));
  }

  async function save() {
    if (!user) return;
    if (!title.trim()) return setError('Give the song a title.');
    if (!chords.length) return setError('No chords found. Put chord names on their own line above the lyrics.');
    setSaving(true);
    setError(null);
    const doc = syncDoc(content, title.trim(), null);
    const { data: song, error: e1 } = await supabase
      .from('songs')
      .insert({
        title: title.trim(),
        artist_id: user.id,
        creation_method: 'manual_upload',
        genre,
        song_data: doc,
        key_signature: doc.key,
        tempo: doc.tempo,
        time_signature: doc.timeSignature.join('/'),
        song_parts: doc.sections.map((s) => s.label),
        song_structure_type: 'custom',
      })
      .select('id')
      .single();
    if (e1 || !song) {
      setSaving(false);
      return setError(errorMessage(e1, 'Could not save the song'));
    }
    const { error: e2 } = await supabase.from('guitar_tabs').insert({
      song_id: song.id,
      content,
      status: 'draft',
      tuning,
      difficulty,
      copyright_holder: profile?.username ?? '',
    });
    if (e2) {
      await supabase.from('songs').delete().eq('id', song.id);
      setSaving(false);
      return setError(errorMessage(e2, 'Could not save the tab'));
    }
    setSaving(false);
    onCreated(song.id);
  }

  return (
    <div className="space-y-5">
      <Card className="space-y-4 p-5 sm:p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label="Genre"><Input value={genre} onChange={(e) => setGenre(e.target.value)} placeholder="Optional" /></Field>
          <Field label="Tuning">
            <Select value={tuning} onChange={(e) => setTuning(e.target.value)}>{Object.keys(TUNINGS).map((t) => <option key={t}>{t}</option>)}</Select>
          </Field>
          <Field label="Difficulty">
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)}>{DIFFICULTIES.map((d) => <option key={d.value}>{d.value}</option>)}</Select>
          </Field>
        </div>
        <Field label="Tab" hint="Chord lines above lyric lines; [Section] headers optional. Key:, Tempo:, Capo: header lines are read too.">
          <TextArea rows={16} value={content} onChange={(e) => setContent(e.target.value)} placeholder={EXAMPLE} className="sheet !whitespace-pre text-sm" spellCheck={false} />
        </Field>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-400 hover:text-white">
          <FileUp className="h-4 w-4" /> Load a .txt file
          <input type="file" accept=".txt,.crd,.chopro,.cho,text/plain" className="hidden" onChange={(e) => e.target.files?.[0] && void pickFile(e.target.files[0])} />
        </label>
      </Card>

      {parsed && (
        <Card className="space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-300">
            <span className="font-semibold text-white">Detected:</span>
            <Badge tone="emerald">Key {parsed.key}</Badge>
            <Badge>{parsed.sections.length} sections</Badge>
            <Badge>{parsed.sections.reduce((n, s) => n + s.lines.length, 0)} lines</Badge>
            {parsed.capo > 0 && <Badge tone="amber">Capo {parsed.capo}</Badge>}
            <span className="text-xs text-slate-500">{parsed.sections.map((s) => s.label).join(' · ')}</span>
          </div>
          <ChordStrip chords={chords} size="sm" />
        </Card>
      )}

      {error && <Alert tone="error" onClose={() => setError(null)}>{error}</Alert>}
      <div className="flex justify-end">
        <Button variant="primary" size="lg" icon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void save()} disabled={!content.trim()}>Save to my songs</Button>
      </div>
    </div>
  );
}
