(() => {
  'use strict';

  const $ = id => document.getElementById(id);
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));

  const pesos = n => '$ ' + new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(n);
  const padNum = (n, digits) => String(n).padStart(digits, '0');
  const LOCAL_STORAGE_KEY = 'mz_raffle_iphone18pro_v1';

  const DEFAULT_RAFFLE = {
    enabled: true,
    title: 'iPhone 18 Pro 256 GB',
    subtitle: 'Nuevo en caja sellada · Garantía oficial',
    image: 'assets/products/iphone-18-pro.webp',
    totalNumbers: 100,
    padDigits: 2,
    priceARS: 30000,
    alias: 'apple.sorteo26',
    holder: 'ROCIO DAIANA ZAYA',
    cbu: '1430001713050593970011',
    drawCondition: 'Al venderse los 100 números',
    reservationMinutes: 30,
    maxPerReservation: 5,
    endpoint: ''
  };

  let whatsappNumber = '5492236606864';
  let raffle = { ...DEFAULT_RAFFLE };
  let numberStates = new Map(); // numberStr -> 'available' | 'reserved' | 'paid'
  let selectedNumbers = new Set();
  let currentFilter = 'all';
  let searchQuery = '';
  let isSubmitting = false;

  const isValidEndpoint = url => {
    if (typeof url !== 'string' || !url.trim()) return false;
    try {
      const parsed = new URL(url.trim());
      return parsed.protocol === 'https:';
    } catch {
      return false;
    }
  };

  function initDefaultStates() {
    numberStates.clear();
    for (let i = 0; i < raffle.totalNumbers; i++) {
      numberStates.set(padNum(i, raffle.padDigits), 'available');
    }
  }

  function applyLocalReservations() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;
      const now = Date.now();
      const cleaned = {};
      for (const [num, entry] of Object.entries(saved)) {
        if (!numberStates.has(num) || !entry) continue;
        if (entry.status === 'paid') {
          numberStates.set(num, 'paid');
          cleaned[num] = entry;
        } else if (entry.status === 'reserved' && (!entry.expiresAt || entry.expiresAt > now)) {
          if (numberStates.get(num) === 'available') {
            numberStates.set(num, 'reserved');
          }
          cleaned[num] = entry;
        }
      }
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(cleaned));
    } catch {
      // Ignore storage errors (private browsing / file:// restrictions)
    }
  }

  function saveLocalReservations(nums) {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      const saved = raw ? JSON.parse(raw) : {};
      const ttlMinutes = Number(raffle.reservationMinutes) || (Number(raffle.reservationHours) || 0.5) * 60;
      const expiresAt = Date.now() + ttlMinutes * 60 * 1000;
      for (const num of nums) {
        saved[num] = { status: 'reserved', expiresAt };
      }
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(saved));
    } catch {
      // Ignore storage errors
    }
  }

  function updateConfigUI() {
    if ($('raffle-model-title')) $('raffle-model-title').textContent = raffle.title;
    if ($('raffle-subtitle')) $('raffle-subtitle').textContent = raffle.subtitle;
    if ($('raffle-price-label')) $('raffle-price-label').textContent = pesos(raffle.priceARS);
    if ($('raffle-total-label')) {
      const last = padNum(raffle.totalNumbers - 1, raffle.padDigits);
      const first = padNum(0, raffle.padDigits);
      $('raffle-total-label').textContent = `${raffle.totalNumbers} números (${first}–${last})`;
    }
    if ($('raffle-draw-label')) $('raffle-draw-label').textContent = raffle.drawCondition;
    if ($('raffle-alias')) $('raffle-alias').textContent = raffle.alias;
    if ($('raffle-holder')) $('raffle-holder').textContent = raffle.holder;
    if ($('raffle-cbu') && raffle.cbu) $('raffle-cbu').textContent = raffle.cbu;
    if ($('raffle-duration-label')) {
      const mins = Number(raffle.reservationMinutes) || 30;
      $('raffle-duration-label').textContent = mins >= 60 && mins % 60 === 0
        ? `${mins / 60} ${mins === 60 ? 'hora' : 'horas'}`
        : `${mins} minutos`;
    }
    if ($('raffle-count-all')) $('raffle-count-all').textContent = String(raffle.totalNumbers);
  }

  function renderProgress() {
    let available = 0;
    let reserved = 0;
    let paid = 0;
    for (const status of numberStates.values()) {
      if (status === 'available') available++;
      else if (status === 'reserved') reserved++;
      else if (status === 'paid') paid++;
    }
    const taken = reserved + paid;
    const pct = raffle.totalNumbers > 0 ? Math.round((taken / raffle.totalNumbers) * 100) : 0;

    if ($('raffle-count-available')) $('raffle-count-available').textContent = String(available);
    if ($('raffle-availability-text')) {
      $('raffle-availability-text').textContent = `${available} disponibles · ${reserved} reservados · ${paid} ocupados`;
    }
    if ($('raffle-progress-pct')) $('raffle-progress-pct').textContent = `${pct}%`;
    if ($('raffle-progress-fill')) $('raffle-progress-fill').style.width = `${pct}%`;
  }

  function renderGrid() {
    const grid = $('raffle-grid');
    if (!grid) return;
    const query = searchQuery.trim();
    const html = [];

    for (const [num, status] of numberStates.entries()) {
      if (currentFilter === 'available' && status !== 'available') continue;
      if (query && !num.includes(query)) continue;

      const isSelected = selectedNumbers.has(num) && status === 'available';
      const stateClass = status === 'paid'
        ? 'is-paid'
        : status === 'reserved'
          ? 'is-reserved'
          : isSelected
            ? 'is-selected'
            : '';

      const labelState = status === 'paid'
        ? 'ocupado'
        : status === 'reserved'
          ? 'reservado'
          : isSelected
            ? 'seleccionado'
            : 'disponible';

      html.push(
        `<button type="button" class="raffle-num ${stateClass}" data-raffle-num="${escape(num)}" ` +
        `aria-pressed="${isSelected ? 'true' : 'false'}" ` +
        `aria-label="Número ${escape(num)}, ${labelState}" ` +
        `${status !== 'available' ? 'disabled' : ''}>${escape(num)}</button>`
      );
    }

    grid.innerHTML = html.length
      ? html.join('')
      : '<p class="raffle-empty-selection" style="grid-column: 1 / -1; padding: 12px 0;">No hay números que coincidan con tu búsqueda.</p>';
  }

  function renderSelection() {
    const sorted = Array.from(selectedNumbers).sort();
    const chipsEl = $('raffle-chips');
    const clearBtn = $('raffle-clear');
    const totalEl = $('raffle-total-amount');

    if (!chipsEl || !totalEl) return;

    if (!sorted.length) {
      chipsEl.innerHTML = '<p class="raffle-empty-selection">Tocá uno o más números disponibles en la grilla.</p>';
      if (clearBtn) clearBtn.hidden = true;
      totalEl.textContent = pesos(0);
      return;
    }

    if (clearBtn) clearBtn.hidden = false;
    chipsEl.innerHTML = sorted.map(num =>
      `<button type="button" class="raffle-chip" data-remove-num="${escape(num)}" aria-label="Quitar número ${escape(num)}">#${escape(num)} ×</button>`
    ).join('');

    totalEl.textContent = pesos(sorted.length * raffle.priceARS);
  }

  function renderAll() {
    // Drop any selected number that is no longer available
    for (const num of Array.from(selectedNumbers)) {
      if (numberStates.get(num) !== 'available') {
        selectedNumbers.delete(num);
      }
    }
    renderProgress();
    renderGrid();
    renderSelection();
  }

  function setSyncStatus(text) {
    const el = $('raffle-sync-status');
    if (el) el.textContent = text;
  }

  async function fetchLiveNumbers() {
    if (!isValidEndpoint(raffle.endpoint)) {
      applyLocalReservations();
      setSyncStatus('Confirmación directa por WhatsApp al enviar el comprobante.');
      renderAll();
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(raffle.endpoint, { signal: controller.signal, cache: 'no-cache' });
      clearTimeout(timeout);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || !Array.isArray(data.numbers)) throw new Error('Formato inválido');

      initDefaultStates();
      for (const item of data.numbers) {
        const key = padNum(item.number, raffle.padDigits);
        if (!numberStates.has(key)) continue;
        if (['available', 'reserved', 'paid'].includes(item.status)) {
          numberStates.set(key, item.status);
        }
      }
      setSyncStatus(`Disponibilidad actualizada en tiempo real · ${new Date().toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}`);
      renderAll();
    } catch {
      applyLocalReservations();
      setSyncStatus('Mostrando disponibilidad guardada. Confirmá tus números por WhatsApp.');
      renderAll();
    }
  }

  function buildWhatsappUrl(nums, name, phone, ig) {
    const total = pesos(nums.length * raffle.priceARS);
    const listText = nums.map(n => `#${n}`).join(', ');
    const lines = [
      `Hola Movil Zone! Quiero confirmar mi participación en el sorteo del ${raffle.title}.`,
      `Números elegidos: ${listText}`,
      `Cantidad: ${nums.length} ${nums.length === 1 ? 'número' : 'números'}`,
      `Total a transferir: ${total}`,
      `Alias: ${raffle.alias} (${raffle.holder})`,
      `Nombre: ${name}`,
      `WhatsApp: ${phone}`
    ];
    if (ig) lines.push(`Instagram: ${ig}`);
    lines.push('', 'Adjunto mi comprobante de pago para confirmar.');
    return `https://wa.me/${whatsappNumber}?text=${encodeURIComponent(lines.join('\n'))}`;
  }

  function showFormError(msg) {
    const err = $('raffle-form-error');
    if (!err) return;
    if (!msg) {
      err.hidden = true;
      err.textContent = '';
    } else {
      err.hidden = false;
      err.textContent = msg;
    }
  }

  function bindEvents() {
    $('raffle-grid')?.addEventListener('click', event => {
      const btn = event.target.closest('[data-raffle-num]');
      if (!btn || btn.disabled) return;
      const num = btn.dataset.raffleNum;
      if (numberStates.get(num) !== 'available') return;
      if (selectedNumbers.has(num)) {
        selectedNumbers.delete(num);
      } else {
        if (selectedNumbers.size >= raffle.maxPerReservation) {
          showFormError(`Podés elegir hasta ${raffle.maxPerReservation} números por reserva. Si querés más, escribinos por WhatsApp.`);
          return;
        }
        selectedNumbers.add(num);
      }
      showFormError('');
      renderAll();
    });

    $('raffle-chips')?.addEventListener('click', event => {
      const chip = event.target.closest('[data-remove-num]');
      if (!chip) return;
      selectedNumbers.delete(chip.dataset.removeNum);
      renderAll();
    });

    $('raffle-clear')?.addEventListener('click', () => {
      selectedNumbers.clear();
      renderAll();
    });

    document.querySelectorAll('[data-raffle-filter]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentFilter = btn.dataset.raffleFilter === 'available' ? 'available' : 'all';
        document.querySelectorAll('[data-raffle-filter]').forEach(b => {
          b.setAttribute('aria-pressed', String(b.dataset.raffleFilter === currentFilter));
        });
        renderGrid();
      });
    });

    $('raffle-search')?.addEventListener('input', event => {
      searchQuery = event.target.value.replace(/\D+/g, '');
      if (event.target.value !== searchQuery) event.target.value = searchQuery;
      renderGrid();
    });

    $('raffle-random')?.addEventListener('click', () => {
      if (selectedNumbers.size >= raffle.maxPerReservation) {
        showFormError(`Podés elegir hasta ${raffle.maxPerReservation} números por reserva. Si querés más, escribinos por WhatsApp.`);
        return;
      }
      const candidates = [];
      for (const [num, status] of numberStates.entries()) {
        if (status === 'available' && !selectedNumbers.has(num)) candidates.push(num);
      }
      if (!candidates.length) {
        showFormError('No quedan más números disponibles para elegir al azar.');
        return;
      }
      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      selectedNumbers.add(picked);
      searchQuery = '';
      if ($('raffle-search')) $('raffle-search').value = '';
      showFormError('');
      renderAll();
    });

    $('raffle-copy-alias')?.addEventListener('click', async () => {
      const feedback = $('raffle-copy-feedback');
      try {
        await navigator.clipboard.writeText(raffle.alias);
        if (feedback) feedback.textContent = `Alias ${raffle.alias} copiado.`;
      } catch {
        if (feedback) feedback.textContent = `Copiá manualmente: ${raffle.alias}`;
      }
    });

    $('raffle-form')?.addEventListener('submit', async event => {
      event.preventDefault();
      if (isSubmitting) return;
      showFormError('');

      const nums = Array.from(selectedNumbers).sort();
      if (!nums.length) {
        showFormError('Elegí al menos un número disponible en la grilla.');
        return;
      }
      if (nums.length > raffle.maxPerReservation) {
        showFormError(`Máximo ${raffle.maxPerReservation} números por reserva.`);
        return;
      }

      const name = $('raffle-name').value.trim();
      const phone = $('raffle-phone').value.trim();
      const ig = $('raffle-ig').value.trim();
      const accepted = $('raffle-terms').checked;

      if (!name || name.length < 2) {
        showFormError('Ingresá tu nombre y apellido.');
        $('raffle-name').focus();
        return;
      }
      if (!phone || phone.replace(/\D+/g, '').length < 7) {
        showFormError('Ingresá un número de WhatsApp válido.');
        $('raffle-phone').focus();
        return;
      }
      if (!accepted) {
        showFormError('Aceptá las bases y condiciones del sorteo para continuar.');
        $('raffle-terms').focus();
        return;
      }

      const submitBtn = $('raffle-submit');
      isSubmitting = true;
      submitBtn.disabled = true;
      submitBtn.textContent = 'Reservando números…';

      try {
        if (isValidEndpoint(raffle.endpoint)) {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 12000);
          // text/plain avoids CORS preflight OPTIONS which Google Apps Script does not handle
          const res = await fetch(raffle.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({
              action: 'reserve',
              numbers: nums,
              name,
              phone,
              instagram: ig
            }),
            signal: controller.signal
          });
          clearTimeout(timeout);
          const data = await res.json();
          if (!data || !data.ok) {
            if (data?.error === 'conflict' && Array.isArray(data.taken)) {
              await fetchLiveNumbers();
              showFormError(`Los números ${data.taken.map(n => '#' + n).join(', ')} acaban de ser reservados por otro participante. Elegí otros disponibles.`);
              return;
            }
            if (data?.message) {
              showFormError(data.message);
              return;
            }
            throw new Error('No se pudo completar la reserva');
          }
        }

        // Mark locally reserved and clear current selection
        for (const num of nums) numberStates.set(num, 'reserved');
        saveLocalReservations(nums);
        selectedNumbers.clear();
        renderAll();

        const waUrl = buildWhatsappUrl(nums, name, phone, ig);
        const total = pesos(nums.length * raffle.priceARS);
        const mins = Number(raffle.reservationMinutes) || 30;
        const durationText = mins >= 60 && mins % 60 === 0
          ? `${mins / 60} ${mins === 60 ? 'hora' : 'horas'}`
          : `${mins} minutos`;
        $('raffle-confirmation-text').textContent =
          `Reservaste ${nums.map(n => '#' + n).join(', ')} (${total}). ` +
          `Tenés ${durationText} para transferir al alias ${raffle.alias} y enviar el comprobante por WhatsApp.`;
        $('raffle-whatsapp-link').href = waUrl;
        $('raffle-confirmation').hidden = false;

        window.open(waUrl, '_blank', 'noopener,noreferrer');
      } catch {
        showFormError('Hubo un problema de conexión al reservar. Intentá nuevamente o escribinos por WhatsApp.');
      } finally {
        isSubmitting = false;
        submitBtn.disabled = false;
        submitBtn.innerHTML = 'Reservar y enviar comprobante por WhatsApp <span aria-hidden="true">↗</span>';
      }
    });
  }

  function bindStandaloneChrome() {
    if ($('product-grid')) return; // index.html already binds header/contact in app.js
    if ($('year')) $('year').textContent = new Date().getFullYear();

    $('menu-toggle')?.addEventListener('click', () => {
      const open = $('main-nav')?.classList.toggle('open');
      $('menu-toggle')?.setAttribute('aria-expanded', String(Boolean(open)));
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        $('main-nav')?.classList.remove('open');
        $('menu-toggle')?.setAttribute('aria-expanded', 'false');
      }
    });

    document.addEventListener('click', event => {
      if (!event.target.closest('.header') || event.target.closest('nav a, nav button[data-contact]')) {
        $('main-nav')?.classList.remove('open');
        $('menu-toggle')?.setAttribute('aria-expanded', 'false');
      }

      const btn = event.target.closest('[data-contact],[data-close]');
      if (!btn) return;

      if (btn.dataset.close) $(btn.dataset.close)?.close();
      if (btn.dataset.contact !== undefined) {
        const msg = btn.dataset.contact;
        if (/^549\d{10}$/.test(whatsappNumber)) {
          window.open(`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
        } else if ($('contact-dialog')) {
          $('contact-message').value = msg;
          $('copy-feedback').textContent = '';
          if (!$('contact-dialog').open) $('contact-dialog').showModal();
        }
      }
    });

    $('copy-message')?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText($('contact-message').value);
        $('copy-feedback').textContent = 'Mensaje copiado con éxito.';
      } catch {
        $('contact-message')?.select();
        $('copy-feedback').textContent = 'Seleccioná el texto y copialo para enviarlo.';
      }
    });
  }

  async function init() {
    bindStandaloneChrome();
    const section = $('sorteo');
    if (!section) return;

    try {
      const res = await fetch('config.json', { cache: 'no-cache' });
      if (res.ok) {
        const cfg = await res.json();
        if (cfg && typeof cfg.whatsapp === 'string' && /^549\d{10}$/.test(cfg.whatsapp)) {
          whatsappNumber = cfg.whatsapp;
        }
        if (cfg && cfg.raffle && typeof cfg.raffle === 'object') {
          raffle = { ...DEFAULT_RAFFLE, ...cfg.raffle };
        }
      }
    } catch {
      // Keep default config (e.g. file:// local preview)
    }

    if (raffle.enabled === false) {
      section.hidden = true;
      return;
    }

    initDefaultStates();
    updateConfigUI();
    bindEvents();
    await fetchLiveNumbers();

    if (isValidEndpoint(raffle.endpoint)) {
      setInterval(() => {
        if (!document.hidden) fetchLiveNumbers();
      }, 20000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) fetchLiveNumbers();
      });
    }
  }

  init();
})();
