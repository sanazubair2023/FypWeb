// ── Sidebar toggle (mobile) ─────────────────────────────────────────────────
(function () {
    var btn = document.getElementById('btnHamburger');
    var sidebar = document.getElementById('appSidebar');
    var overlay = document.getElementById('sidebarOverlay');
    function toggle() {
        if (!sidebar) return;
        sidebar.classList.toggle('open');
        if (overlay) overlay.classList.toggle('show');
    }
    if (btn) btn.addEventListener('click', toggle);
    if (overlay) overlay.addEventListener('click', toggle);
})();

// ── CSRF helper: reads the antiforgery token from any form on the page ───────
function getAntiForgeryToken() {
    var el = document.querySelector('input[name="__RequestVerificationToken"]');
    return el ? el.value : '';
}

// ── JSON POST helper (adds antiforgery header) ───────────────────────────────
async function postJson(url, body) {
    try {
        var res = await fetch(url, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'RequestVerificationToken': getAntiForgeryToken()
            },
            body: JSON.stringify(body)
        });
        var data = await res.json().catch(function () { return {}; });
        if (!res.ok) return { ok: false, message: data.message || 'The request could not be completed (' + res.status + ').' };
        return data;
    } catch (e) {
        return { ok: false, message: 'Network error. Check your connection and try again.' };
    }
}

// ── Geolocation → returns {latitude, longitude} ──────────────────────────────
// Same options as the RN Map screen (Geolocation.getCurrentPosition).
function getBrowserLocation() {
    return new Promise(function (resolve, reject) {
        if (!navigator.geolocation) { reject('Geolocation not supported by this browser.'); return; }
        navigator.geolocation.getCurrentPosition(
            function (pos) { resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }); },
            function (err) { reject(err.message || 'Unable to retrieve your location.'); },
            { enableHighAccuracy: false, timeout: 20000, maximumAge: 10000 }
        );
    });
}

// ── Reusable Leaflet pin-drop map (port of the RN Map screen) ───────────────
// options: { elementId, lat, lng, onPick(lat,lng), readOnly, popup }
// RN behaviour: zoom 15 always, the blue pin is always on the map (saved
// position or the Rawalpindi fallback centre), search picks zoom to 17.
function initPinMap(options) {
    var startLat = (options.lat != null && !isNaN(options.lat)) ? options.lat : 33.6844;   // Rawalpindi fallback (RN FALLBACK_CENTER)
    var startLng = (options.lng != null && !isNaN(options.lng)) ? options.lng : 73.0479;

    var map = L.map(options.elementId, { zoomControl: true, attributionControl: true }).setView([startLat, startLng], 15);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors'
    }).addTo(map);

    // Primary user marker (blue, movable) — same style as the RN Map screen.
    var userIcon = L.divIcon({
        html: '<div style="background:#1E64D3;width:18px;height:18px;border-radius:50%;border:3px solid #FFF;box-shadow:0 2px 6px rgba(0,0,0,0.4);"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9],
        className: ''
    });

    var marker = null;
    var current = { lat: startLat, lng: startLng };
    function place(lat, lng) {
        current = { lat: lat, lng: lng };
        if (marker) { marker.setLatLng([lat, lng]); }
        else {
            marker = L.marker([lat, lng], { icon: userIcon, draggable: !options.readOnly }).addTo(map);
            if (options.popup) marker.bindPopup(options.popup);
            if (!options.readOnly) {
                marker.on('dragend', function (e) {
                    var p = e.target.getLatLng();
                    current = { lat: p.lat, lng: p.lng };
                    if (options.onPick) options.onPick(p.lat, p.lng);
                });
            }
        }
        if (options.onPick) options.onPick(lat, lng);
    }
    // RN always shows the pin — at the saved position or the fallback centre.
    place(startLat, startLng);

    if (!options.readOnly) {
        map.on('click', function (e) { place(e.latlng.lat, e.latlng.lng); });
    }

    // give Leaflet a tick to size correctly inside flex/tab layouts
    setTimeout(function () { map.invalidateSize(); }, 250);

    return {
        map: map,
        // RN moveUserPinTo: move the pin and zoom to 17 with animation.
        setPoint: function (lat, lng) { place(lat, lng); map.setView([lat, lng], 17, { animate: true }); },
        getPoint: function () { return { lat: current.lat, lng: current.lng }; }
    };
}

// ── Star rating render (read-only) ───────────────────────────────────────────
function renderStars(value) {
    var full = Math.floor(value);
    var half = (value - full) >= 0.5;
    var html = '';
    for (var i = 1; i <= 5; i++) {
        if (i <= full) html += '<i class="bi bi-star-fill"></i>';
        else if (i === full + 1 && half) html += '<i class="bi bi-star-half"></i>';
        else html += '<i class="bi bi-star"></i>';
    }
    return html;
}


// Worker notification unread badge. Only numeric JSON is inserted into the DOM.
(function () {
    var badge = document.getElementById('workerNotificationBadge');
    if (!badge) return;
    async function refresh() {
        try {
            var response = await fetch(badge.getAttribute('data-notification-url'), { headers: { 'Accept': 'application/json' } });
            if (!response.ok) return;
            var data = await response.json();
            var count = Number.isFinite(data.count) ? Math.max(0, data.count) : 0;
            badge.textContent = count > 99 ? '99+' : String(count);
            badge.classList.toggle('d-none', count === 0);
            badge.setAttribute('aria-label', count + ' unread notifications');
        } catch (e) { /* retain the last known count during a transient failure */ }
    }
    refresh();
    setInterval(refresh, 60000);
})();


// Habit metadata can define mutually exclusive groups (for example, one
// smoking preference). The server validates the same rule; this is only UX.
(function () {
    document.querySelectorAll('.habit-choice[data-habit-group]').forEach(function (input) {
        input.addEventListener('change', function () {
            if (!this.checked) return;
            var group = this.getAttribute('data-habit-group');
            if (!group) return;
            var form = this.closest('form') || document;
            form.querySelectorAll('.habit-choice[data-habit-group]').forEach(function (other) {
                if (other !== input && other.getAttribute('data-habit-group') === group) other.checked = false;
            });
        });
    });
})();

// Photon place search — port of the RN Map screen search (same public
// geocoder, same debounce / bias / messages). Results are rendered as text,
// never as HTML. Map/pin and native geolocation remain usable when the
// service cannot be reached.
// options: { inputId, resultsId, onPick(lat,lng,label), getBias() -> {lat,lng} }
function initPhotonPlaceSearch(options) {
    var input = document.getElementById(options.inputId || 'placeSearch');
    var results = document.getElementById(options.resultsId || 'placeResults');
    if (!input || !results) return;
    var timer = null, activeRequest = null, requestId = 0;
    var spinner = document.getElementById(options.spinnerId || 'placeSearchSpinner');
    var clearBtn = document.getElementById(options.clearId || 'placeSearchClear');
    function clearResults() { results.replaceChildren(); }
    function setSearching(on) {
        if (spinner) spinner.classList.toggle('d-none', !on);
        if (clearBtn) clearBtn.classList.toggle('d-none', on || !input.value.trim());
    }
    function message(text) {
        clearResults();
        var div = document.createElement('div');
        div.className = 'small text-muted mt-1';
        div.textContent = text; results.appendChild(div);
    }
    // RN formatPhotonPlace: [name, street, district, city, state, country], deduped.
    function placeLabel(p) {
        var parts = [];
        [p.name, p.street, p.district, p.city, p.state, p.country].forEach(function (value) {
            var label = typeof value === 'string' ? value.trim() : '';
            if (label && parts.indexOf(label) === -1) parts.push(label);
        });
        return parts.join(', ');
    }
    function choose(feature) {
        var coordinates = feature.geometry && feature.geometry.coordinates;
        if (!coordinates || coordinates.length < 2) return;
        var p = feature.properties || {};
        var label = placeLabel(p);
        requestId++;
        input.value = label || p.name || 'Selected place';
        clearResults();
        setSearching(false);
        options.onPick(Number(coordinates[1]), Number(coordinates[0]), input.value);
    }
    input.addEventListener('input', function () {
        clearTimeout(timer);
        var query = input.value.trim();
        var myRequest = ++requestId;
        if (activeRequest) activeRequest.abort();
        if (query.length < 2) {
            clearResults();
            setSearching(false);
            if (query.length === 1) message('Type at least 2 characters to search.');
            return;
        }
        clearResults();
        timer = setTimeout(async function () {
            activeRequest = new AbortController();
            setSearching(true);
            try {
                var params = ['q=' + encodeURIComponent(query), 'limit=5', 'lang=en'];
                var bias = options.getBias ? options.getBias() : null;
                if (bias && isFinite(bias.lat) && isFinite(bias.lng)) {
                    params.push('lat=' + bias.lat, 'lon=' + bias.lng, 'zoom=12');
                }
                var response = await fetch('https://photon.komoot.io/api/?' + params.join('&'), {
                    signal: activeRequest.signal, headers: { 'Accept': 'application/json' }
                });
                if (!response.ok) throw new Error('Place search returned ' + response.status);
                var data = await response.json();
                if (myRequest !== requestId) return;
                clearResults();
                var features = (data.features || []).slice(0, 5);
                if (!features.length) { message('No matching places found.'); return; }
                features.forEach(function (feature) {
                    var p = feature.properties || {};
                    var button = document.createElement('button');
                    button.type = 'button'; button.className = 'list-group-item list-group-item-action';
                    button.textContent = placeLabel(p) || 'Unnamed place';
                    button.addEventListener('click', function () { choose(feature); });
                    results.appendChild(button);
                });
                var attr = document.createElement('div');
                attr.className = 'small text-muted mt-1';
                attr.style.fontSize = '9.5px';
                attr.textContent = 'Search: Photon · Map data: OpenStreetMap contributors';
                results.appendChild(attr);
            } catch (e) {
                if (e.name !== 'AbortError' && myRequest === requestId) {
                    clearResults();
                    message('Place search is unavailable right now. Please try again.');
                }
            } finally {
                if (myRequest === requestId) setSearching(false);
            }
        }, 1000);
    });
    if (clearBtn) {
        clearBtn.addEventListener('click', function () {
            requestId++;
            if (activeRequest) activeRequest.abort();
            input.value = '';
            clearResults();
            setSearching(false);
            input.focus();
        });
    }
}
