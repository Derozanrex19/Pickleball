import { Check, Lock, X } from 'lucide-react';
import { useState } from 'react';
import { PADDLES } from '../game/paddles';
import type { PaddleSpec } from '../game/types';
import { PaddleIcon } from './PaddleIcon';

interface PaddleShopModalProps {
  cash: number;
  ownedIds: string[];
  equippedId: string;
  onBuy: (paddle: PaddleSpec) => void;
  onEquip: (paddleId: string) => void;
  onClose: () => void;
}

const STAT_ROWS: Array<{ key: keyof PaddleSpec['stats']; label: string }> = [
  { key: 'power', label: 'Power' },
  { key: 'control', label: 'Control' },
  { key: 'spin', label: 'Spin' },
  { key: 'sweetSpot', label: 'Sweet Spot' },
  { key: 'reach', label: 'Reach' },
  { key: 'handSpeed', label: 'Hand Speed' },
];

export function PaddleShopModal({
  cash,
  ownedIds,
  equippedId,
  onBuy,
  onEquip,
  onClose,
}: PaddleShopModalProps) {
  const [selectedId, setSelectedId] = useState(equippedId);
  const selected = PADDLES.find((p) => p.id === selectedId) ?? PADDLES[0];
  const isOwned = ownedIds.includes(selected.id);
  const isEquipped = equippedId === selected.id;
  const canAfford = cash >= selected.price;

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#071019]/82 p-4 sm:p-6">
      <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-[#0f1d2c] border border-white/12 rounded-xl overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white leading-none">
              Pro Paddle Shop
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Authentic specs · Every paddle changes power, control, spin, reach, and sweet spot in game
            </p>
          </div>
          <div className="flex items-center gap-5 shrink-0">
            <div className="text-right">
              <div className="text-[11px] text-slate-400">Available Cash</div>
              <div className="font-display text-2xl font-bold text-[#d9f22b] tabular-nums leading-none">
                ${cash.toLocaleString()}
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="Close Pro Shop"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1.15fr_1fr] overflow-hidden">
          {/* Paddle Catalog Grid */}
          <div className="overflow-y-auto p-5 border-b lg:border-b-0 lg:border-r border-white/10">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-3">
              {PADDLES.map((paddle) => {
                const owned = ownedIds.includes(paddle.id);
                const eq = equippedId === paddle.id;
                const active = selected.id === paddle.id;
                return (
                  <button
                    key={paddle.id}
                    onClick={() => setSelectedId(paddle.id)}
                    className={`group flex items-center gap-3 p-3 rounded-lg border text-left transition-colors ${
                      active
                        ? 'bg-[#193048] border-[#d9f22b]/80'
                        : 'bg-[#132436] border-white/8 hover:border-white/25'
                    }`}
                  >
                    <PaddleIcon paddle={paddle} className="w-12 h-16 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-sky-300 truncate">
                        {paddle.brand}
                      </div>
                      <div className="text-sm font-semibold text-white truncate leading-tight">
                        {paddle.model}
                      </div>
                      <div className="mt-1.5 text-xs tabular-nums flex items-center gap-2">
                        {eq ? (
                          <span className="text-[#d9f22b] font-semibold">Equipped</span>
                        ) : owned ? (
                          <span className="text-emerald-300 font-medium">Owned</span>
                        ) : (
                          <span className={cash >= paddle.price ? 'text-white font-semibold' : 'text-slate-400'}>
                            ${paddle.price}
                          </span>
                        )}
                        <span className="text-slate-500">·</span>
                        <span className="text-slate-400">{paddle.thicknessMm}mm</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Paddle Details & Buy/Equip */}
          <div className="overflow-y-auto p-6 flex flex-col gap-5 bg-[#0c1824]">
            <div className="flex items-center gap-5">
              <div className="w-24 h-32 rounded-lg bg-[#142537] border border-white/10 flex items-center justify-center shrink-0">
                <PaddleIcon paddle={selected} className="w-20 h-28" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-sky-300">{selected.brand}</div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold text-white leading-tight">
                  {selected.model}
                </h3>
                <div className="text-xs text-slate-300 mt-1.5">
                  {selected.thicknessMm}mm {selected.core} · {selected.surface}
                </div>
                <div className="text-xs text-slate-400 mt-0.5 capitalize">
                  Shape: {selected.shape.replace('-', ' ')}
                </div>
              </div>
            </div>

            {/* Stat Bars */}
            <div className="space-y-2.5 pt-2 border-t border-white/10">
              {STAT_ROWS.map(({ key, label }) => {
                const val = selected.stats[key];
                const barColor =
                  val >= 90 ? 'bg-[#d9f22b]' : val >= 78 ? 'bg-sky-400' : 'bg-slate-400';
                return (
                  <div key={key} className="grid grid-cols-[84px_1fr_32px] items-center gap-3 text-xs">
                    <span className="text-slate-300 font-medium">{label}</span>
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-300`}
                        style={{ width: `${val}%` }}
                      />
                    </div>
                    <span className="text-right font-semibold text-white tabular-nums">{val}</span>
                  </div>
                );
              })}
            </div>

            {/* Pros & Cons */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/10 text-xs">
              <div>
                <div className="text-emerald-300 font-semibold mb-1.5">Pros</div>
                <ul className="space-y-1.5 text-slate-200 leading-relaxed">
                  {selected.pros.map((pro) => (
                    <li key={pro} className="flex items-start gap-1.5">
                      <span className="text-emerald-400 font-bold">+</span>
                      <span>{pro}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="text-amber-300 font-semibold mb-1.5">Cons</div>
                <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                  {selected.cons.map((con) => (
                    <li key={con} className="flex items-start gap-1.5">
                      <span className="text-amber-400 font-bold">−</span>
                      <span>{con}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Action CTA */}
            <div className="mt-auto pt-3 border-t border-white/10">
              {isEquipped ? (
                <button
                  disabled
                  className="w-full py-3 rounded-lg bg-white/10 text-[#d9f22b] font-semibold text-sm flex items-center justify-center gap-2 cursor-default"
                >
                  <Check className="w-4 h-4" />
                  Currently Equipped
                </button>
              ) : isOwned ? (
                <button
                  onClick={() => onEquip(selected.id)}
                  className="w-full py-3 rounded-lg bg-[#d9f22b] hover:bg-[#e4fa4f] text-[#0b1622] font-bold text-sm transition-colors"
                >
                  Equip Paddle
                </button>
              ) : (
                <button
                  onClick={() => onBuy(selected)}
                  disabled={!canAfford}
                  className={`w-full py-3 rounded-lg font-bold text-sm flex items-center justify-center gap-2 transition-colors ${
                    canAfford
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-[#071611]'
                      : 'bg-white/8 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  {!canAfford && <Lock className="w-4 h-4" />}
                  {canAfford ? `Buy Paddle · $${selected.price}` : `Need $${selected.price - cash} more`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
