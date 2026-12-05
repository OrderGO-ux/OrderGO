// Shared World Countries, Flags (flagcdn) & Complete Dynamic City Loader
window.OrderGOGeo = (() => {
  const FALLBACK_COUNTRIES = [
    { name: 'United States', iso2: 'us', cities: ['Atlanta', 'Austin', 'Boston', 'Chicago', 'Dallas', 'Denver', 'Houston', 'Las Vegas', 'Los Angeles', 'Miami', 'New York', 'Orlando', 'Philadelphia', 'Phoenix', 'San Diego', 'San Francisco', 'Seattle', 'Washington'] },
    { name: 'United Kingdom', iso2: 'gb', cities: ['Belfast', 'Birmingham', 'Bristol', 'Cardiff', 'Edinburgh', 'Glasgow', 'Leeds', 'Liverpool', 'London', 'Manchester', 'Newcastle', 'Nottingham', 'Oxford', 'Sheffield'] },
    { name: 'Canada', iso2: 'ca', cities: ['Calgary', 'Edmonton', 'Halifax', 'Hamilton', 'Mississauga', 'Montreal', 'Ottawa', 'Quebec City', 'Toronto', 'Vancouver', 'Winnipeg'] },
    { name: 'Nigeria', iso2: 'ng', cities: ['Aba', 'Abeokuta', 'Abuja', 'Akure', 'Asaba', 'Benin City', 'Calabar', 'Enugu', 'Ibadan', 'Ilorin', 'Jos', 'Kaduna', 'Kano', 'Lagos', 'Maiduguri', 'Owerri', 'Port Harcourt', 'Uyo', 'Warri'] },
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

  let cachedList = null;
  const cityCache = new Map();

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

  function populateCountryCityPair(countrySelect, citySelect, flagImgEl, defaultCountry = 'United States') {
    loadCountriesAndCities().then(list => {
      countrySelect.innerHTML = list
        .map(c => `<option value="${c.name}" data-iso2="${c.iso2}">${c.name}</option>`)
        .join('');

      const match = list.find(c => c.name.toLowerCase() === defaultCountry.toLowerCase()) || list[0];
      if (match) countrySelect.value = match.name;

      const renderCityOptions = cities => {
        const currentVal = citySelect.value;
        citySelect.innerHTML = cities.map(city => `<option value="${city}">${city}</option>`).join('');
        if (currentVal && cities.includes(currentVal)) citySelect.value = currentVal;
      };

      const syncCitiesAndFlag = async () => {
        const chosen = list.find(c => c.name === countrySelect.value) || list[0];
        if (flagImgEl && chosen?.iso2) {
          flagImgEl.src = `https://flagcdn.com/w40/${chosen.iso2.toLowerCase()}.png`;
          flagImgEl.alt = chosen.name;
          flagImgEl.style.display = 'block';
        } else if (flagImgEl) {
          flagImgEl.style.display = 'none';
        }

        renderCityOptions(chosen?.cities || [countrySelect.value]);
        const fullCities = await fetchFullCitiesForCountry(chosen.name, chosen.cities);
        if (countrySelect.value === chosen.name && fullCities.length >= (chosen.cities?.length || 0)) {
          renderCityOptions(fullCities);
        }
      };

      countrySelect.addEventListener('change', syncCitiesAndFlag);
      syncCitiesAndFlag();
    });
  }

  return { loadCountriesAndCities, populateCountryCityPair };
})();
