import { FISH_SPECIES, GEAR_UPGRADES, getLureById } from '../fishing/FishCatalog';
import type { PlayerProgress } from '../fishing/FishingStateMachine';

export class JournalShopModal {
  private readonly backdrop: HTMLDivElement;
  private readonly bodyEl: HTMLElement;
  private readonly coinsEl: HTMLElement;
  private activeTab: 'journal' | 'shop' | 'history' = 'journal';
  private onBuy: (id: string) => boolean;
  private onClose: () => void;
  private latestProgress: PlayerProgress | null = null;

  constructor(
    parent: HTMLElement,
    onBuy: (id: string) => boolean,
    onClose: () => void,
  ) {
    this.onBuy = onBuy;
    this.onClose = onClose;

    this.backdrop = document.createElement('div');
    this.backdrop.className = 'modal-backdrop';
    this.backdrop.hidden = true;
    this.backdrop.innerHTML = `
      <div class="journal-card" role="dialog" aria-modal="true" aria-label="Diário e Equipamentos">
        <div class="journal-top">
          <div>
            <h2>Diário de Pesca & Equipamentos</h2>
            <p class="journal-sub">Lago Alvorada · 8 Espécies Catalogadas</p>
          </div>
          <div class="journal-top-right">
            <span class="coin-pill" data-role="coins">120 🪙</span>
            <button type="button" class="icon-close" data-action="close" aria-label="Fechar">✕</button>
          </div>
        </div>

        <div class="journal-tabs">
          <button type="button" class="tab-btn active" data-tab="journal">Espécies</button>
          <button type="button" class="tab-btn" data-tab="shop">Equipamentos</button>
          <button type="button" class="tab-btn" data-tab="history">Capturas</button>
        </div>

        <div class="journal-body" data-role="body"></div>
      </div>
    `;
    parent.appendChild(this.backdrop);

    this.bodyEl = this.backdrop.querySelector('[data-role="body"]') as HTMLElement;
    this.coinsEl = this.backdrop.querySelector('[data-role="coins"]') as HTMLElement;

    this.backdrop.querySelector('[data-action="close"]')?.addEventListener('click', () => this.close());
    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });

    this.backdrop.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as 'journal' | 'shop' | 'history';
        this.activeTab = tab;
        this.backdrop.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        if (this.latestProgress) this.render(this.latestProgress);
      });
    });
  }

  public open(progress: PlayerProgress, tab?: 'journal' | 'shop' | 'history'): void {
    if (tab) {
      this.activeTab = tab;
      this.backdrop.querySelectorAll<HTMLButtonElement>('.tab-btn').forEach((b) =>
        b.classList.toggle('active', b.dataset.tab === tab),
      );
    }
    this.latestProgress = progress;
    this.backdrop.hidden = false;
    this.render(progress);
  }

  public close(): void {
    if (this.backdrop.hidden) return;
    this.backdrop.hidden = true;
    this.onClose();
  }

  public isOpen(): boolean {
    return !this.backdrop.hidden;
  }

  public render(progress: PlayerProgress): void {
    this.latestProgress = progress;
    this.coinsEl.textContent = `${progress.coins} 🪙`;

    if (this.activeTab === 'journal') {
      const timeNames: Record<string, string> = {
        dawn: 'Alvorada',
        noon: 'Meio-Dia',
        sunset: 'Pôr do Sol',
        night: 'Noite',
      };
      this.bodyEl.innerHTML = `<div class="species-grid">${FISH_SPECIES.map((sp) => {
        const rec = progress.recordsBySpecies[sp.id];
        const lures = sp.preferredLures.map((id) => getLureById(id).shortName).join(' · ');
        const times = sp.activeTimes.map((t) => timeNames[t] ?? t).join(', ');
        return `
          <div class="species-item ${rec ? 'discovered' : ''}">
            <div class="species-head">
              <div>
                <strong>${sp.name}</strong>
                <span class="sci-inline">${sp.scientificName}</span>
              </div>
              <span class="species-swatch" style="background:linear-gradient(135deg, ${sp.colors.dorsal}, ${sp.colors.flank}, ${sp.colors.stripe})"></span>
            </div>
            <p class="species-desc">${sp.description}</p>
            <div class="species-meta">
              <span>Iscas: <b>${lures}</b></span>
              <span>Horário: <b>${times}</b></span>
              <span>Prof.: <b>${sp.preferredDepthMin}–${sp.preferredDepthMax}m</b></span>
            </div>
            <div class="species-rec">
              ${
                rec
                  ? `Recorde: <b>${rec.maxWeightKg.toFixed(2)} kg</b> · ${rec.count} captura${rec.count > 1 ? 's' : ''}`
                  : 'Ainda não capturado'
              }
            </div>
          </div>
        `;
      }).join('')}</div>`;
      return;
    }

    if (this.activeTab === 'shop') {
      const catNames: Record<string, string> = {
        rod: 'Vara',
        reel: 'Carretilha',
        line: 'Linha',
      };
      this.bodyEl.innerHTML = `<div class="shop-grid">${GEAR_UPGRADES.map((up) => {
        const owned = progress.ownedGear.includes(up.id);
        const canAfford = progress.coins >= up.price;
        return `
          <div class="shop-item ${owned ? 'owned' : ''}">
            <span class="shop-cat">${catNames[up.category]}</span>
            <strong>${up.name}</strong>
            <p>${up.description}</p>
            <div class="shop-stat">${up.statLabel}</div>
            <div class="shop-foot">
              ${
                owned
                  ? `<span class="equipped-tag">✓ Equipado</span>`
                  : `<button type="button" class="btn-buy" data-buy="${up.id}" ${canAfford ? '' : 'disabled'}>
                      Comprar · ${up.price} 🪙
                    </button>`
              }
            </div>
          </div>
        `;
      }).join('')}</div>`;

      this.bodyEl.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.buy!;
          if (this.onBuy(id) && this.latestProgress) {
            this.render(this.latestProgress);
          }
        });
      });
      return;
    }

    // History tab
    if (progress.catches.length === 0) {
      this.bodyEl.innerHTML = `<div class="empty-history">Nenhuma captura registrada ainda. Arremesse no lago para iniciar seu viveiro!</div>`;
      return;
    }

    this.bodyEl.innerHTML = `<div class="history-list">${progress.catches
      .map(
        (c) => `
      <div class="history-row">
        <div>
          <strong>${c.speciesName}</strong>
          <span class="rarity-mini rarity-${c.rarity}">${c.rarity.toUpperCase()}</span>
        </div>
        <div class="history-nums">
          <span>${c.weightKg.toFixed(2)} kg</span>
          <span>${c.lengthCm} cm</span>
          <span>${getLureById(c.lureId).shortName}</span>
        </div>
      </div>
    `,
      )
      .join('')}</div>`;
  }
}
