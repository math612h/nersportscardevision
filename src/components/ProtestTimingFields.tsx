import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
export function ProtestTimingFields({ delay, duration, onDelay, onDuration, inherited = false }: { delay: string; duration: string; onDelay: (v: string) => void; onDuration: (v: string) => void; inherited?: boolean }) {
  return <div className="space-y-3 rounded-md border border-border p-3">
    <p className="text-sm font-semibold">Protestvindue · separat for hver server</p>
    <p className="text-xs text-muted-foreground">Åbner efter serverens egen løbsstart. {inherited ? 'Lad felterne stå tomme for at bruge ligaens standard (normalt 1 og 24 timer).' : 'Standard: åbner 1 time efter start og er åbent i 24 timer.'}</p>
    <div className="grid grid-cols-2 gap-3">
      <Label className="space-y-2">Timer efter start<Input aria-label="Timer efter start" type="number" min={0} max={168} step={0.25} value={delay} placeholder="Ligaens standard" onChange={e => onDelay(e.target.value)} /></Label>
      <Label className="space-y-2">Åbent i timer<Input aria-label="Åbent i timer" type="number" min={0.25} max={720} step={0.25} value={duration} placeholder="Ligaens standard" onChange={e => onDuration(e.target.value)} /></Label>
    </div>
  </div>;
}
