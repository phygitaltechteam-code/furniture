import {Overlay} from '@/components/ui';
import {useQuotationFollowUp} from '@/lib/react-query/queriesAndMutations/quotation';
import {
  CHANNEL_LABEL,
  FollowUpChannel,
  FollowUpOutcome,
  OUTCOME_LABEL,
  QuotationStatus,
} from '@/types/quotation';
import {MessageCircle, Phone, X} from 'lucide-react';
import {useEffect, useState} from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  quotation: {
    id: string;
    quotationNumber: string;
    customerName: string;
    customerPhone: string;
    status: QuotationStatus;
  };
}

/** yyyy-mm-dd of today + n days, in local time */
const inDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (v: number) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const QUICK_DATES = [
  {label: 'Tomorrow', days: 1},
  {label: 'In 3 days', days: 3},
  {label: 'In a week', days: 7},
  {label: 'In 2 weeks', days: 14},
];

const chip = (active: boolean) =>
  `rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
    active
      ? 'border-burgundy bg-burgundy text-white'
      : 'border-ivory-300 bg-white text-espresso hover:bg-ivory-100'
  }`;

/** Log a call / WhatsApp / visit about a quotation and set the next follow-up date */
export default function FollowUpDialog({open, onClose, quotation}: Props) {
  const save = useQuotationFollowUp();
  const [channel, setChannel] = useState<FollowUpChannel>('CALL');
  const [outcome, setOutcome] = useState<FollowUpOutcome>('THINKING');
  const [note, setNote] = useState('');
  const [next, setNext] = useState(inDays(3));
  const [status, setStatus] = useState<'' | 'ACCEPTED' | 'REJECTED'>('');

  useEffect(() => {
    if (!open) return;
    setChannel('CALL');
    setOutcome('THINKING');
    setNote('');
    setNext(inDays(3));
    setStatus('');
  }, [open]);

  const closing = status === 'REJECTED' || outcome === 'NOT_INTERESTED';
  const phone = quotation.customerPhone.replace(/\D/g, '');
  const waPhone = phone.length === 10 ? `91${phone}` : phone;
  const waText = encodeURIComponent(
    `Hello ${quotation.customerName}, following up on our quotation ${quotation.quotationNumber}. Do let us know if you have any questions.`,
  );

  const submit = () =>
    save.mutate(
      {
        id: quotation.id,
        channel,
        outcome,
        note: note.trim() || undefined,
        nextFollowUpAt: closing ? null : next || null,
        status: status || undefined,
      },
      {onSuccess: onClose},
    );

  return (
    <Overlay open={open} onClose={onClose} label="Log follow-up">
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-ivory-300 bg-white shadow-2xl"
      >
        <div className="flex items-start justify-between border-b border-ivory-200 bg-ivory-50 px-5 py-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-espresso">
              Log follow-up
            </h3>
            <p className="text-xs text-outline">
              {quotation.quotationNumber} · {quotation.customerName} ·{' '}
              {quotation.customerPhone}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-outline hover:text-espresso"
          >
            <X size={18} />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex flex-wrap gap-2">
            <a
              href={`tel:${phone}`}
              className="btn-ghost"
              onClick={() => setChannel('CALL')}
            >
              <Phone size={14} /> Call
            </a>
            <a
              href={`https://wa.me/${waPhone}?text=${waText}`}
              target="_blank"
              rel="noreferrer"
              className="btn-ghost"
              onClick={() => setChannel('WHATSAPP')}
            >
              <MessageCircle size={14} /> WhatsApp
            </a>
          </div>

          <div>
            <p className="mb-1.5 text-label-caps uppercase text-outline">How</p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(CHANNEL_LABEL) as FollowUpChannel[]).map((c) => (
                <button
                  key={c}
                  type="button"
                  className={chip(channel === c)}
                  onClick={() => setChannel(c)}
                >
                  {CHANNEL_LABEL[c]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="mb-1.5 text-label-caps uppercase text-outline">
              Customer said
            </p>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(OUTCOME_LABEL) as FollowUpOutcome[]).map((o) => (
                <button
                  key={o}
                  type="button"
                  className={chip(outcome === o)}
                  onClick={() => setOutcome(o)}
                >
                  {OUTCOME_LABEL[o]}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="text-label-caps uppercase text-outline">Note</span>
            <textarea
              rows={2}
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. wants the 3-seater in walnut, will visit Sunday"
              className="mt-1 w-full resize-none rounded border border-ivory-300 bg-ivory-50 px-3 py-2 text-body-sm text-espresso focus:border-burgundy focus:bg-white focus:outline-none"
            />
          </label>

          <div>
            <p className="mb-1.5 text-label-caps uppercase text-outline">
              Next follow-up
            </p>
            {closing ? (
              <p className="text-xs text-outline">
                No more follow-up: the quotation is closed.
              </p>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {QUICK_DATES.map((q) => (
                  <button
                    key={q.days}
                    type="button"
                    className={chip(next === inDays(q.days))}
                    onClick={() => setNext(inDays(q.days))}
                  >
                    {q.label}
                  </button>
                ))}
                <input
                  type="date"
                  value={next}
                  min={inDays(0)}
                  onChange={(e) => setNext(e.target.value)}
                  className="rounded border border-ivory-300 bg-white px-2 py-1 text-xs text-espresso focus:border-burgundy focus:outline-none"
                />
                <button
                  type="button"
                  className={chip(!next)}
                  onClick={() => setNext('')}
                >
                  None
                </button>
              </div>
            )}
          </div>

          {quotation.status !== 'ACCEPTED' && (
            <label className="block">
              <span className="text-label-caps uppercase text-outline">
                Quotation
              </span>
              <select
                value={status}
                onChange={(e) =>
                  setStatus(e.target.value as '' | 'ACCEPTED' | 'REJECTED')
                }
                className="mt-1 w-full rounded border border-ivory-300 bg-ivory-50 px-3 py-2 text-body-sm text-espresso focus:border-burgundy focus:outline-none"
              >
                <option value="">Keep as it is</option>
                <option value="ACCEPTED">Customer accepted it</option>
                <option value="REJECTED">Customer rejected it</option>
              </select>
            </label>
          )}
          {quotation.status === 'ACCEPTED' && (
            <label className="flex items-center gap-2 text-body-sm text-espresso">
              <input
                type="checkbox"
                checked={status === 'REJECTED'}
                onChange={(e) => setStatus(e.target.checked ? 'REJECTED' : '')}
              />
              Customer changed their mind (reject it)
            </label>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-ivory-200 px-5 py-3">
          <button type="button" onClick={onClose} className="btn-ghost">
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={save.isPending}
          >
            {save.isPending ? 'Saving…' : 'Save follow-up'}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
