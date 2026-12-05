// Shared World Countries, Flags (flagcdn) & Dynamic City Loader
window.OrderGOGeo = (() => {
  const FALLBACK_COUNTRIES = [
    { name: 'United States', iso2: 'US', cities: ['Los Angeles', 'New York', 'Dallas', 'Chicago', 'Miami', 'San Francisco', 'Houston', 'Atlanta'] },
    { name: 'United Kingdom', iso2: 'GB', cities: ['London', 'Manchester', 'Birmingham', 'Liverpool', 'Edinburgh', 'Leeds'] },
    { name: 'Canada', iso2: 'CA', cities: ['Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa'] },
    { name: 'Nigeria', iso2: 'NG', cities: ['Lagos', 'Abuja', 'Port Harcourt', 'Kano', 'Ibadan'] },
    { name: 'United Arab Emirates', iso2: 'AE', cities: ['Dubai', 'Abu Dhabi', 'Sharjah'] },
    { name: 'Germany', iso2: 'DE', cities: ['Berlin', 'Frankfurt', 'Munich', 'Hamburg'] },
    { name: 'France', iso2: 'FR', cities: ['Paris', 'Lyon', 'Marseille', 'Nice'] },
    { name: 'China', iso2: 'CN', cities: ['Shanghai', 'Shenzhen', 'Beijing', 'Guangzhou', 'Hong Kong'] },
    { name: 'Japan', iso2: 'JP', cities: ['Tokyo', 'Osaka', 'Yokohama', 'Nagoya'] },
    { name: 'India', iso2: 'IN', cities: ['Mumbai', 'New Delhi', 'Bengaluru', 'Chennai', 'Hyderabad'] },
    { name: 'Ghana', iso2: 'GH', cities: ['Accra', 'Kumasi', 'Takoradi'] },
    { name: 'South Africa', iso2: 'ZA', cities: ['Johannesburg', 'Cape Town', 'Durban'] },
    { name: 'Australia', iso2: 'AU', cities: ['Sydney', 'Melbourne', 'Brisbane', 'Perth'] },
    { name: 'Brazil', iso2: 'BR', cities: ['Sao Paulo', 'Rio de Janeiro', 'Brasilia'] }
  ];

  let cachedList = null;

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
            cities: Array.isArray(c.cities) && c.cities.length ? c.cities : [c.country]
          }))
          .sort((a, b) => a.name.localeCompare(b.name));
        return cachedList;
      }
    } catch {
      // Fallback if offline
    }
    cachedList = FALLBACK_COUNTRIES.map(c => ({ ...c, iso2: c.iso2.toLowerCase() }));
    return cachedList;
  }

  function populateCountryCityPair(countrySelect, citySelect, flagImgEl, defaultCountry = 'United States') {
    loadCountriesAndCities().then(list => {
      countrySelect.innerHTML = list
        .map(c => `<option value="${c.name}" data-iso2="${c.iso2}">${c.name}</option>`)
        .join('');

      const match = list.find(c => c.name.toLowerCase() === defaultCountry.toLowerCase()) || list[0];
      if (match) countrySelect.value = match.name;

      const syncCitiesAndFlag = () => {
        const chosen = list.find(c => c.name === countrySelect.value) || list[0];
        if (flagImgEl && chosen?.iso2) {
          flagImgEl.src = `https://flagcdn.com/w40/${chosen.iso2.toLowerCase()}.png`;
          flagImgEl.alt = chosen.name;
          flagImgEl.style.display = 'block';
        } else if (flagImgEl) {
          flagImgEl.style.display = 'none';
        }
        const cities = chosen?.cities || [];
        citySelect.innerHTML = cities.slice(0, 400).map(city => `<option value="${city}">${city}</option>`).join('');
      };

      countrySelect.addEventListener('change', syncCitiesAndFlag);
      syncCitiesAndFlag();
    });
  }

  return { loadCountriesAndCities, populateCountryCityPair };
})();
