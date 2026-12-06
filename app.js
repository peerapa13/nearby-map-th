(() => {
  const CATEGORY_META = {
    market: { label: 'ตลาด / ช้อป', icon: '🛍️', color: '#f97316', badgeClass: 'cat-market' },
    restaurant: { label: 'ร้านอาหาร', icon: '🍜', color: '#eab308', badgeClass: 'cat-restaurant' },
    cafe: { label: 'คาเฟ่', icon: '☕', color: '#8b5cf6', badgeClass: 'cat-cafe' },
    karaoke: { label: 'คาราโอเกะ', icon: '🎤', color: '#ec4899', badgeClass: 'cat-karaoke' },
    hangout: { label: 'ที่เที่ยว / เดินเล่น', icon: '🌿', color: '#10b981', badgeClass: 'cat-hangout' },
    countdown: { label: 'เคาท์ดาวน์ปีใหม่', icon: '🎆', color: '#f59e0b', badgeClass: 'cat-countdown' },
    toilet: { label: 'ห้องน้ำสาธารณะ', icon: '🚻', color: '#0891b2', badgeClass: 'cat-toilet' },
    shower: { label: 'ที่อาบน้ำสาธารณะ', icon: '🚿', color: '#06b6d4', badgeClass: 'cat-shower' },
  };

  const TILE_LAYERS = {
    osm: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }),
    satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      attribution: 'Tiles &copy; Esri',
      maxZoom: 19,
    }),
  };

  const STORAGE_KEY = 'nearbyMapFavs_v1';

  const state = {
    activeHub: 'aphiwat',
    activeCategory: 'all',
    searchQuery: '',
    sortBy: 'distance',
    selectedPlaceId: null,
    showRadius: true,
    activeLayer: 'osm',
    favorites: loadFavorites(),
  };

  function loadFavorites() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? new Set(JSON.parse(raw)) : new Set();
    } catch {
      return new Set();
    }
  }

  function saveFavorites() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...state.favorites]));
    } catch {
      // ignore storage errors
    }
  }

  // Initialize Map
  const map = L.map('map', { zoomControl: true }).setView([HUBS.aphiwat.lat, HUBS.aphiwat.lng], 14);
  TILE_LAYERS.osm.addTo(map);

  const markersLayer = L.layerGroup().addTo(map);
  const radiusLayer = L.layerGroup().addTo(map);
  const routeLayer = L.layerGroup().addTo(map);
  const markerById = new Map();

  // DOM refs
  const hubTabs = document.querySelectorAll('.hub-tab');
  const hubBanner = document.getElementById('hubBanner');
  const searchInput = document.getElementById('searchInput');
  const clearSearchBtn = document.getElementById('clearSearchBtn');
  const categoryChips = document.getElementById('categoryChips');
  const sortSelect = document.getElementById('sortSelect');
  const placeList = document.getElementById('placeList');
  const resultSummary = document.getElementById('resultSummary');
  const recenterBtn = document.getElementById('recenterBtn');
  const toggleRadiusBtn = document.getElementById('toggleRadiusBtn');
  const layerBtns = document.querySelectorAll('.layer-btn');
  const sidebar = document.getElementById('sidebar');
  const mobileToggleBtn = document.getElementById('mobileToggleBtn');
  const mobileCount = document.getElementById('mobileCount');

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const toRad = (deg) => (deg * Math.PI) / 180;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function formatDistance(km) {
    if (km < 1) {
      return `${Math.round(km * 1000)} ม.`;
    }
    return `${km.toFixed(1)} กม.`;
  }

  function estimateTravel(km) {
    if (km <= 1.2) {
      const mins = Math.max(2, Math.round(km * 13));
      return `🚶 เดิน ~${mins} นาที`;
    }
    const mins = Math.max(4, Math.round(km * 3.2));
    return `🚕 รถ/วิน ~${mins} นาที`;
  }

  function gmapUrl(lat, lng, query) {
    if (query) {
      return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
    }
    return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
  }

  function getHubPlaces(hubKey) {
    return PLACES.filter((p) => hubKey === 'all' || p.hub === hubKey).map((p) => {
      const hub = HUBS[p.hub];
      const distKm = haversineKm(hub.lat, hub.lng, p.lat, p.lng);
      return { ...p, distKm, hubName: hub.shortName };
    });
  }

  function getFilteredPlaces() {
    const q = state.searchQuery.trim().toLowerCase();
    let list = getHubPlaces(state.activeHub);

    if (state.activeCategory === 'favorites') {
      list = list.filter((p) => state.favorites.has(p.id));
    } else if (state.activeCategory !== 'all') {
      list = list.filter((p) => p.category === state.activeCategory);
    }

    if (q) {
      list = list.filter((p) => {
        const haystack = [
          p.name,
          p.desc,
          p.area || '',
          p.hours || '',
          p.hubName,
          ...(p.tags || []),
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      });
    }

    if (state.sortBy === 'distance') {
      list.sort((a, b) => a.distKm - b.distKm);
    } else if (state.sortBy === 'category') {
      list.sort((a, b) => a.category.localeCompare(b.category) || a.distKm - b.distKm);
    } else if (state.sortBy === 'name') {
      list.sort((a, b) => a.name.localeCompare(b.name, 'th'));
    }

    return list;
  }

  function updateCategoryCounts() {
    const base = getHubPlaces(state.activeHub);
    const counts = {
      all: base.length,
      market: base.filter((p) => p.category === 'market').length,
      restaurant: base.filter((p) => p.category === 'restaurant').length,
      cafe: base.filter((p) => p.category === 'cafe').length,
      karaoke: base.filter((p) => p.category === 'karaoke').length,
      hangout: base.filter((p) => p.category === 'hangout').length,
      countdown: base.filter((p) => p.category === 'countdown').length,
      toilet: base.filter((p) => p.category === 'toilet').length,
      shower: base.filter((p) => p.category === 'shower').length,
      favorites: base.filter((p) => state.favorites.has(p.id)).length,
    };
    Object.entries(counts).forEach(([cat, val]) => {
      const el = categoryChips.querySelector(`[data-count="${cat}"]`);
      if (el) el.textContent = val;
    });
  }

  function renderHubBanner() {
    if (state.activeHub === 'all') {
      hubBanner.innerHTML = `
        <div class="hub-banner-top">
          <div>
            <h2>🌏 ภาพรวมทั้งหมด 5 พิกัดหลัก</h2>
            <p>กรุงเทพอภิวัฒน์ • หัวลำโพง • สยาม • บางแสน • พัทยา (${PLACES.length} สถานที่แนะนำ)</p>
          </div>
        </div>
      `;
      return;
    }

    const hub = HUBS[state.activeHub];
    hubBanner.innerHTML = `
      <div class="hub-banner-top">
        <div>
          <h2>${hub.icon} ${hub.name}</h2>
          <p>${hub.subtitle}</p>
        </div>
        <a class="hub-gmap-link" href="${gmapUrl(hub.lat, hub.lng, hub.gmapQuery)}" target="_blank" rel="noopener noreferrer">
          📍 Google Maps
        </a>
      </div>
    `;
  }

  function createPinIcon(cat) {
    const meta = CATEGORY_META[cat];
    if (cat === 'countdown') {
      return L.divIcon({
        className: 'custom-pin-wrapper',
        html: `<div class="countdown-pin" title="จุดเคาท์ดาวน์ปีใหม่">${meta.icon}</div>`,
        iconSize: [38, 38],
        iconAnchor: [19, 19],
        popupAnchor: [0, -22],
      });
    }
    return L.divIcon({
      className: 'custom-pin-wrapper',
      html: `<div class="custom-pin" style="background:${meta.color}"><span>${meta.icon}</span></div>`,
      iconSize: [34, 34],
      iconAnchor: [17, 34],
      popupAnchor: [0, -30],
    });
  }

  function createHubIcon(hub) {
    return L.divIcon({
      className: 'hub-pin-wrapper',
      html: `<div class="hub-pin" title="${hub.name}">${hub.icon}</div>`,
      iconSize: [44, 44],
      iconAnchor: [22, 22],
      popupAnchor: [0, -24],
    });
  }

  function renderMapMarkers(places) {
    markersLayer.clearLayers();
    radiusLayer.clearLayers();
    routeLayer.clearLayers();
    markerById.clear();

    const hubsToRender = state.activeHub === 'all' ? Object.values(HUBS) : [HUBS[state.activeHub]];

    hubsToRender.forEach((hub) => {
      const hubMarker = L.marker([hub.lat, hub.lng], {
        icon: createHubIcon(hub),
        zIndexOffset: 1000,
      }).addTo(markersLayer);

      hubMarker.bindPopup(`
        <div class="popup-box">
          <span class="cat-badge" style="background:#fee2e2;color:#b91c1c">📌 จุดตั้งต้นหลัก</span>
          <h3>${hub.icon} ${hub.name}</h3>
          <p>${hub.subtitle}</p>
          <a class="popup-link" href="${gmapUrl(hub.lat, hub.lng, hub.gmapQuery)}" target="_blank" rel="noopener noreferrer">เปิดนำทาง Google Maps</a>
        </div>
      `);

      if (state.showRadius) {
        L.circle([hub.lat, hub.lng], {
          radius: 1000,
          color: hub.color,
          weight: 1.5,
          dashArray: '5 5',
          fillColor: hub.color,
          fillOpacity: 0.06,
        }).addTo(radiusLayer);

        L.circle([hub.lat, hub.lng], {
          radius: 3000,
          color: hub.color,
          weight: 1,
          dashArray: '3 6',
          fillOpacity: 0.01,
        }).addTo(radiusLayer);
      }
    });

    places.forEach((p) => {
      const meta = CATEGORY_META[p.category];
      const marker = L.marker([p.lat, p.lng], {
        icon: createPinIcon(p.category),
      }).addTo(markersLayer);

      marker.bindTooltip(`${meta.icon} ${p.name}`, { direction: 'top', offset: [0, -28] });

      marker.bindPopup(`
        <div class="popup-box">
          <span class="cat-badge ${meta.badgeClass}">${meta.icon} ${meta.label}</span>
          <h3>${p.name}</h3>
          <p>${p.desc}</p>
          <div class="popup-meta">
            <div>📏 ห่างจาก${p.hubName} <strong>${formatDistance(p.distKm)}</strong> (${estimateTravel(p.distKm)})</div>
            ${p.hours ? `<div>🕒 ${p.hours}</div>` : ''}
          </div>
          <a class="popup-link" href="${gmapUrl(p.lat, p.lng, p.gmapQuery)}" target="_blank" rel="noopener noreferrer">🗺️ นำทาง Google Maps</a>
          ${p.sourceUrl ? `<a class="popup-link popup-source-link" href="${p.sourceUrl}" target="_blank" rel="noopener noreferrer">ข้อมูล OpenStreetMap</a>` : ''}
        </div>
      `);

      marker.on('click', () => {
        selectPlace(p.id, { fly: false });
      });

      markerById.set(p.id, marker);
    });
  }

  function renderPlaceList(places) {
    resultSummary.textContent = `พบ ${places.length} สถานที่`;
    const countSpan = document.getElementById('mobileCount');
    if (countSpan) countSpan.textContent = places.length;

    if (places.length === 0) {
      placeList.innerHTML = `
        <div class="empty-state">
          <div style="font-size:2rem;margin-bottom:8px">🔍</div>
          <strong>ไม่พบสถานที่ที่ตรงกับเงื่อนไข</strong>
          <p>ลองเปลี่ยนหมวดหมู่หรือล้างคำค้นหาดูนะครับ</p>
        </div>
      `;
      return;
    }

    placeList.innerHTML = places
      .map((p) => {
        const meta = CATEGORY_META[p.category];
        const isFav = state.favorites.has(p.id);
        const isSelected = state.selectedPlaceId === p.id;
        const isCountdown = p.category === 'countdown';
        return `
          <article class="place-card ${isSelected ? 'selected' : ''} ${isCountdown ? 'is-countdown' : ''}" data-id="${p.id}">
            <div class="card-head">
              <div class="card-title-group">
                <span class="cat-badge ${meta.badgeClass}">${meta.icon} ${meta.label}</span>
                ${state.activeHub === 'all' ? `<span class="tag">📌 ${p.hubName}</span>` : ''}
              </div>
              <button class="fav-btn ${isFav ? 'active' : ''}" data-fav="${p.id}" title="บันทึกสถานที่โปรด" aria-label="บันทึกสถานที่โปรด">
                ${isFav ? '❤️' : '🤍'}
              </button>
            </div>

            <h3 class="place-name">${p.name}</h3>
            <p class="place-desc">${p.desc}</p>

            <div class="card-meta">
              <span class="meta-pill">📏 ${formatDistance(p.distKm)}</span>
              <span class="meta-pill">${estimateTravel(p.distKm)}</span>
              ${p.hours ? `<span class="meta-pill">🕒 ${p.hours}</span>` : ''}
            </div>

            <div class="card-actions">
              <div class="tags-row">
                ${(p.tags || []).slice(0, 3).map((t) => `<span class="tag">#${t}</span>`).join('')}
                ${p.sourceUrl ? `<a class="tag source-link" href="${p.sourceUrl}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">OpenStreetMap ↗</a>` : ''}
              </div>
              <a class="btn-navigate" href="${gmapUrl(p.lat, p.lng, p.gmapQuery)}" target="_blank" rel="noopener noreferrer" onclick="event.stopPropagation()">
                นำทาง ↗
              </a>
            </div>
          </article>
        `;
      })
      .join('');
  }

  function selectPlace(placeId, { fly = true } = {}) {
    state.selectedPlaceId = placeId;
    const place = PLACES.find((p) => p.id === placeId);
    if (!place) return;

    document.querySelectorAll('.place-card').forEach((card) => {
      card.classList.toggle('selected', card.dataset.id === placeId);
    });

    const card = placeList.querySelector(`.place-card[data-id="${placeId}"]`);
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    const hub = HUBS[place.hub];
    routeLayer.clearLayers();
    L.polyline(
      [
        [hub.lat, hub.lng],
        [place.lat, place.lng],
      ],
      {
        color: '#2563eb',
        weight: 3,
        dashArray: '8 8',
        opacity: 0.85,
      }
    ).addTo(routeLayer);

    const marker = markerById.get(placeId);
    if (fly) {
      map.flyTo([place.lat, place.lng], 15, { duration: 0.65 });
      if (marker) {
        setTimeout(() => marker.openPopup(), 350);
      }
      if (window.innerWidth <= 900) {
        sidebar.classList.remove('open');
        mobileToggleBtn.innerHTML = `📋 ดูรายการสถานที่ (<span id="mobileCount">${getFilteredPlaces().length}</span>)`;
      }
    }
  }

  function focusHubView() {
    if (state.activeHub === 'all') {
      const bounds = L.latLngBounds(Object.values(HUBS).map((h) => [h.lat, h.lng]));
      map.fitBounds(bounds.pad(0.22));
      return;
    }
    const hub = HUBS[state.activeHub];
    map.flyTo([hub.lat, hub.lng], hub.zoom || 14, { duration: 0.7 });
  }

  function renderAll({ recenter = false } = {}) {
    renderHubBanner();
    updateCategoryCounts();
    const filtered = getFilteredPlaces();
    renderPlaceList(filtered);
    renderMapMarkers(filtered);
    if (recenter) {
      focusHubView();
    }
  }

  // Event Listeners
  hubTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      hubTabs.forEach((t) => t.classList.remove('active'));
      btn.classList.add('active');
      state.activeHub = btn.dataset.hub;
      state.selectedPlaceId = null;
      renderAll({ recenter: true });
    });
  });

  categoryChips.addEventListener('click', (e) => {
    const chip = e.target.closest('.chip');
    if (!chip) return;
    categoryChips.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.activeCategory = chip.dataset.cat;
    renderAll();
  });

  searchInput.addEventListener('input', () => {
    state.searchQuery = searchInput.value;
    clearSearchBtn.hidden = !state.searchQuery;
    renderAll();
  });

  clearSearchBtn.addEventListener('click', () => {
    searchInput.value = '';
    state.searchQuery = '';
    clearSearchBtn.hidden = true;
    renderAll();
  });

  sortSelect.addEventListener('change', () => {
    state.sortBy = sortSelect.value;
    renderAll();
  });

  placeList.addEventListener('click', (e) => {
    const favBtn = e.target.closest('[data-fav]');
    if (favBtn) {
      e.stopPropagation();
      const id = favBtn.dataset.fav;
      if (state.favorites.has(id)) {
        state.favorites.delete(id);
      } else {
        state.favorites.add(id);
      }
      saveFavorites();
      renderAll();
      return;
    }

    const card = e.target.closest('.place-card');
    if (card) {
      selectPlace(card.dataset.id, { fly: true });
    }
  });

  recenterBtn.addEventListener('click', () => {
    focusHubView();
  });

  toggleRadiusBtn.addEventListener('click', () => {
    state.showRadius = !state.showRadius;
    toggleRadiusBtn.textContent = `⭕ วงรัศมี: ${state.showRadius ? 'เปิด' : 'ปิด'}`;
    renderMapMarkers(getFilteredPlaces());
  });

  layerBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.layer;
      if (next === state.activeLayer) return;
      map.removeLayer(TILE_LAYERS[state.activeLayer]);
      TILE_LAYERS[next].addTo(map);
      state.activeLayer = next;
      layerBtns.forEach((b) => b.classList.toggle('active', b.dataset.layer === next));
    });
  });

  mobileToggleBtn.addEventListener('click', () => {
    const isOpen = sidebar.classList.toggle('open');
    const count = getFilteredPlaces().length;
    mobileToggleBtn.innerHTML = isOpen
      ? '🗺️ กลับไปดูแผนที่'
      : `📋 ดูรายการสถานที่ (<span id="mobileCount">${count}</span>)`;
  });

  // Initial render
  renderAll({ recenter: true });
})();
