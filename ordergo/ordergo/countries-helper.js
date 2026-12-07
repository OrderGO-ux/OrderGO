// Shared World Countries, Flags (flagcdn) & Searchable Glassic Country/City Picker
window.OrderGOGeo = (() => {
  const FALLBACK_COUNTRIES = [
    { name: 'United States', iso2: 'us', cities: ['Atlanta', 'Austin', 'Boston', 'Chicago', 'Dallas', 'Denver', 'Houston', 'Las Vegas', 'Los Angeles', 'Miami', 'New York', 'Orlando', 'Philadelphia', 'Phoenix', 'San Diego', 'San Francisco', 'Seattle', 'Washington'] },
    { name: 'United Kingdom', iso2: 'gb', cities: ['Belfast', 'Birmingham', 'Bristol', 'Cardiff', 'Edinburgh', 'Glasgow', 'Leeds', 'Liverpool', 'London', 'Manchester', 'Newcastle', 'Nottingham', 'Oxford', 'Sheffield'] },
    { name: 'Nigeria', iso2: 'ng', cities: ['Aba', 'Abeokuta', 'Abuja', 'Akure', 'Asaba', 'Benin City', 'Calabar', 'Enugu', 'Ibadan', 'Ilorin', 'Jos', 'Kaduna', 'Kano', 'Lagos', 'Maiduguri', 'Owerri', 'Port Harcourt', 'Uyo', 'Warri'] },
    { name: 'Canada', iso2: 'ca', cities: ['Calgary', 'Edmonton', 'Halifax', 'Hamilton', 'Mississauga', 'Montreal', 'Ottawa', 'Quebec City', 'Toronto', 'Vancouver', 'Winnipeg'] },
    { name: 'Ghana', iso2: 'gh', cities: ['Accra', 'Cape Coast', 'Ho', 'Koforidua', 'Kumasi', 'Sekondi-Takoradi', 'Sunyani', 'Tamale', 'Tema'] },
    { name: 'United Arab Emirates', iso2: 'ae', cities: ['Abu Dhabi', 'Ajman', 'Al Ain', 'Dubai', 'Fujairah', 'Ras Al Khaimah', 'Sharjah'] },
    { name: 'Germany', iso2: 'de', cities: ['Berlin', 'Bremen', 'Cologne', 'Dortmund', 'Dresden', 'Dusseldorf', 'Frankfurt', 'Hamburg', 'Hanover', 'Leipzig', 'Munich', 'Stuttgart'] },
    { name: 'France', iso2: 'fr', cities: ['Bordeaux', 'Lille', 'Lyon', 'Marseille', 'Montpellier', 'Nantes', 'Nice', 'Paris', 'Strasbourg', 'Toulouse'] },
    { name: 'China', iso2: 'cn', cities: ['Beijing', 'Chengdu', 'Chongqing', 'Guangzhou', 'Hangzhou', 'Hong Kong', 'Nanjing', 'Shanghai', 'Shenzhen', 'Tianjin', 'Wuhan', 'Xian'] },
    { name: 'Japan', iso2: 'jp', cities: ['Fukuoka', 'Hiroshima', 'Kobe', 'Kyoto', 'Nagoya', 'Osaka', 'Sapporo', 'Sendai', 'Tokyo', 'Yokohama'] },
    { name: 'India', iso2: 'in', cities: ['Ahmedabad', 'Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Jaipur', 'Kolkata', 'Lucknow', 'Mumbai', 'Pune', 'Surat'] },
    { name: 'South Africa', iso2: 'za', cities: ['Bloemfontein', 'Cape Town', 'Durban', 'East London', 'Johannesburg', 'Port Elizabeth', 'Pretoria'] },
    { name: 'Australia', iso2: 'au', cities: ['Adelaide', 'Brisbane', 'Canberra', 'Darwin', 'Gold Coast', 'Hobart', 'Melbourne', 'Perth', 'Sydney'] },
    { name: 'Brazil', iso2: 'br', cities: ['Belo Horizonte', 'Brasilia', 'Curitiba', 'Fortaleza', 'Manaus', 'Porto Alegre', 'Recife', 'Rio de Janeiro', 'Salvador', 'Sao Paulo'] }
  ];

  const POPULAR_NAMES = ['United States', 'United Kingdom', 'Nigeria', 'Canada', 'United Arab Emirates', 'Ghana', 'Germany', 'China'];

  let cachedList = null;
  const cityCache = new Map();
  let pickerBackdrop = null;
  let activeSession = null;

  async function loadCountriesAndCities() {
    if (cachedList) return cachedList;
    try {
      const [countriesRes, codesRes] = await Promise.all([
        fetch('https://countriesnow.space/api/v0.1/countries'),
        fetch('https://countriesnow.space/api/v0.1/countries/iso')
      ]);
      const cJson = await countriesRes.json();
      const isoJson = await codesRes.json();
      const isoMap = new Map();
      (isoJson?.data || []).forEach(item => {
        isoMap.set(item.name.toLowerCase(), (item.Iso2 || '').toLowerCase());
      });

      if (Array.isArray(cJson?.data) && cJson.data.length > 20) {
        cachedList = cJson.data
          .map(c => ({
            name: c.country,
            iso2: isoMap.get(c.country.toLowerCase()) || '',
            cities: Array.isArray(c.cities) && c.cities.length ? [...new Set(c.cities)].sort((a, b) => a.localeCompare(b)) : [c.country]
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return cachedList;
      }
    } catch {
      // fallback below
    }
    cachedList = FALLBACK_COUNTRIES;
    return cachedList;
  }

  async function fetchFullCitiesForCountry(countryName, initialCities = []) {
    const key = countryName.toLowerCase();
    if (cityCache.has(key)) return cityCache.get(key);
    try {
      const res = await fetch('https://countriesnow.space/api/v0.1/countries/cities', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ country: countryName })
      });
      const json = await res.json();
      if (Array.isArray(json?.data) && json.data.length) {
        const sorted = [...new Set(json.data)].sort((a, b) => a.localeCompare(b));
        cityCache.set(key, sorted);
        return sorted;
      }
    } catch {
      // ignore
    }
    return initialCities;
  }

  function ensurePickerModal() {
    if (pickerBackdrop) return;
    pickerBackdrop = document.createElement('div');
    pickerBackdrop.id = 'ordergo-geo-picker';
    pickerBackdrop.className = 'picker-backdrop';
    pickerBackdrop.innerHTML = `
      <div class="picker-glass-sheet" role="dialog" aria-modal="true">
        <div class="picker-head">
          <strong id="geo-picker-title" style="font-size:1rem;font-weight:800;">Select Country</strong>
          <button id="geo-picker-close" type="button" class="modal-close-btn" aria-label="Close">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
        <div class="picker-search-wrap">
          <input id="geo-picker-search" type="search" class="picker-search-input" placeholder="Search..." autocomplete="off" />
        </div>
        <div id="geo-picker-quick-tabs" class="picker-quick-tabs"></div>
        <div id="geo-picker-list" class="picker-list"></div>
      </div>
    `;
    document.body.appendChild(pickerBackdrop);

    pickerBackdrop.addEventListener('click', e => {
      if (e.target === pickerBackdrop) closePicker();
    });
    document.getElementById('geo-picker-close').addEventListener('click', closePicker);
    document.getElementById('geo-picker-search').addEventListener('input', () => renderPickerList());
  }

  function closePicker() {
    if (pickerBackdrop) pickerBackdrop.classList.remove('open');
    activeSession = null;
  }

  function openPicker(config) {
    ensurePickerModal();
    activeSession = config;
    document.getElementById('geo-picker-title').textContent = config.title;
    const searchEl = document.getElementById('geo-picker-search');
    searchEl.value = '';
    searchEl.placeholder = config.placeholder || 'Type to search...';

    renderQuickTabs();
    renderPickerList();
    pickerBackdrop.classList.add('open');
    setTimeout(() => searchEl.focus(), 80);
  }

  function renderQuickTabs() {
    const tabsEl = document.getElementById('geo-picker-quick-tabs');
    if (!activeSession) return;

    if (activeSession.mode === 'country') {
      const popular = activeSession.items.filter(c => POPULAR_NAMES.includes(c.name));
      tabsEl.innerHTML = popular
        .map(
          c => `<button type="button" class="picker-quick-tab ${c.name === activeSession.currentValue ? 'active' : ''}" data-quick-pick="${c.name}">
            ${c.iso2 ? `<img src="https://flagcdn.com/w20/${c.iso2}.png" alt="" style="width:16px;height:12px;border-radius:2px;object-fit:cover;">` : ''}
            <span>${c.name === 'United States' ? 'USA' : c.name === 'United Kingdom' ? 'UK' : c.name === 'United Arab Emirates' ? 'UAE' : c.name}</span>
          </button>`
        )
        .join('');
    } else {
      const topCities = activeSession.items.slice(0, 10);
      tabsEl.innerHTML = topCities
        .map(
          city => `<button type="button" class="picker-quick-tab ${city === activeSession.currentValue ? 'active' : ''}" data-quick-pick="${city}">
            <span>${city}</span>
          </button>`
        )
        .join('');
    }

    tabsEl.querySelectorAll('[data-quick-pick]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeSession.onSelect(btn.dataset.quickPick);
        closePicker();
      });
    });
  }

  function renderPickerList() {
    if (!activeSession) return;
    const listEl = document.getElementById('geo-picker-list');
    const q = document.getElementById('geo-picker-search').value.trim().toLowerCase();

    if (activeSession.mode === 'country') {
      const matches = q
        ? activeSession.items.filter(c => c.name.toLowerCase().includes(q))
        : activeSession.items;

      const slice = matches.slice(0, 140);
      listEl.innerHTML = slice.length
        ? slice
            .map(
              c => `<button type="button" class="picker-item ${c.name === activeSession.currentValue ? 'selected' : ''}" data-pick-val="${c.name}">
                <span class="picker-item-left">
                  ${c.iso2 ? `<img src="https://flagcdn.com/w40/${c.iso2}.png" alt="${c.name}" class="flag-preview" loading="lazy">` : ''}
                  <span>${c.name}</span>
                </span>
                ${c.name === activeSession.currentValue ? '<span style="color:var(--orange);font-size:12px;">Selected</span>' : ''}
              </button>`
            )
            .join('')
        : `<p style="padding:12px;font-size:13px;color:var(--text-muted);">No country matches "${q}"</p>`;
    } else {
      const matches = q
        ? activeSession.items.filter(city => city.toLowerCase().includes(q))
        : activeSession.items;

      const slice = matches.slice(0, 150);
      let html = slice
        .map(
          city => `<button type="button" class="picker-item ${city === activeSession.currentValue ? 'selected' : ''}" data-pick-val="${city}">
            <span>${city}</span>
            ${city === activeSession.currentValue ? '<span style="color:var(--orange);font-size:12px;">Selected</span>' : ''}
          </button>`
        )
        .join('');

      if (q && !matches.some(m => m.toLowerCase() === q)) {
        const rawText = document.getElementById('geo-picker-search').value.trim();
        html =
          `<button type="button" class="picker-item" data-pick-val="${rawText}" style="border:1px dashed var(--orange);">
            <span>Use custom city: <strong>${rawText}</strong></span>
          </button>` + html;
      }

      listEl.innerHTML = html || `<p style="padding:12px;font-size:13px;color:var(--text-muted);">Type any city name above.</p>`;
    }

    listEl.querySelectorAll('[data-pick-val]').forEach(btn => {
      btn.addEventListener('click', () => {
        activeSession.onSelect(btn.dataset.pickVal);
        closePicker();
      });
    });
  }

  function populateCountryCityPair(countrySelect, citySelect, flagImgEl, defaultCountry = 'United States') {
    // Hide native selects & replace visually with sleek glassic searchable buttons
    countrySelect.style.display = 'none';
    citySelect.style.display = 'none';
    if (flagImgEl) flagImgEl.style.display = 'none';

    const countryBtn = document.createElement('button');
    countryBtn.type = 'button';
    countryBtn.className = 'picker-trigger-btn';
    countryBtn.innerHTML = `<span class="picker-trigger-left"><img class="flag-preview" alt="" style="display:none;"><span>Loading countries...</span></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m6 9 6 6 6-6"/></svg>`;
    countrySelect.parentNode.insertBefore(countryBtn, countrySelect.nextSibling);

    const cityBtn = document.createElement('button');
    cityBtn.type = 'button';
    cityBtn.className = 'picker-trigger-btn';
    cityBtn.innerHTML = `<span class="picker-trigger-left"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f97316" stroke-width="2.2"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg><span>Select city...</span></span><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="m6 9 6 6 6-6"/></svg>`;
    citySelect.parentNode.insertBefore(cityBtn, citySelect.nextSibling);

    let countriesList = [];
    let currentCities = [];

    const updateTriggers = () => {
      const chosen = countriesList.find(c => c.name === countrySelect.value) || countriesList[0];
      const flagEl = countryBtn.querySelector('img');
      const labelEl = countryBtn.querySelector('span span');
      if (chosen?.iso2) {
        flagEl.src = `https://flagcdn.com/w40/${chosen.iso2}.png`;
        flagEl.style.display = 'block';
      } else {
        flagEl.style.display = 'none';
      }
      labelEl.textContent = chosen?.name || countrySelect.value;

      const cityLabelEl = cityBtn.querySelector('span span');
      cityLabelEl.textContent = citySelect.value || currentCities[0] || 'Select City';
    };

    const setCities = cities => {
      currentCities = cities.length ? cities : [countrySelect.value];
      const prev = citySelect.value;
      citySelect.innerHTML = currentCities.map(c => `<option value="${c}">${c}</option>`).join('');
      if (prev && currentCities.includes(prev)) {
        citySelect.value = prev;
      } else {
        citySelect.value = currentCities[0];
      }
      updateTriggers();
    };

    loadCountriesAndCities().then(list => {
      countriesList = list;
      countrySelect.innerHTML = list.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
      const def = list.find(c => c.name.toLowerCase() === defaultCountry.toLowerCase()) || list[0];
      countrySelect.value = def.name;
      setCities(def.cities);

      fetchFullCitiesForCountry(def.name, def.cities).then(full => {
        if (countrySelect.value === def.name) setCities(full);
      });
    });

    countrySelect._setGeoValue = async (targetCountry, targetCity) => {
      const list = countriesList.length ? countriesList : await loadCountriesAndCities();
      if (!list.length) return;
      const match =
        list.find(c => c.name.toLowerCase() === String(targetCountry || '').toLowerCase()) || list[0];
      countrySelect.value = match.name;
      setCities(match.cities || [match.name]);
      const full = await fetchFullCitiesForCountry(match.name, match.cities || []);
      if (countrySelect.value === match.name) {
        if (targetCity && !full.some(c => c.toLowerCase() === String(targetCity).toLowerCase())) {
          full.unshift(targetCity);
        }
        setCities(full);
        if (targetCity) {
          const exactCity = full.find(c => c.toLowerCase() === String(targetCity).toLowerCase()) || targetCity;
          citySelect.value = exactCity;
          updateTriggers();
        }
      }
    };

    countryBtn.addEventListener('click', () => {
      openPicker({
        mode: 'country',
        title: 'Select Country',
        placeholder: 'Search any country...',
        items: countriesList,
        currentValue: countrySelect.value,
        onSelect: async selectedName => {
          countrySelect.value = selectedName;
          const chosen = countriesList.find(c => c.name === selectedName);
          citySelect.value = '';
          setCities(chosen?.cities || [selectedName]);
          const full = await fetchFullCitiesForCountry(selectedName, chosen?.cities || []);
          if (countrySelect.value === selectedName) setCities(full);
        }
      });
    });

    cityBtn.addEventListener('click', () => {
      openPicker({
        mode: 'city',
        title: `Cities in ${countrySelect.value}`,
        placeholder: 'Search or type any city...',
        items: currentCities,
        currentValue: citySelect.value,
        onSelect: selectedCity => {
          if (!currentCities.includes(selectedCity)) {
            currentCities.unshift(selectedCity);
            citySelect.innerHTML = currentCities.map(c => `<option value="${c}">${c}</option>`).join('');
          }
          citySelect.value = selectedCity;
          updateTriggers();
        }
      });
    });
  }

  return { loadCountriesAndCities, populateCountryCityPair };
})();
