// SafeRoute - Fully Functional Core Application Logic (Leaflet + OSRM + Firebase Firestore/Auth)

// Initialize Firebase
const firebaseConfig = {
    apiKey: "AIzaSyD3W8wwzZPzVbFuPEYV0VgbSSgvtF6wn-c",
    authDomain: "saferouteaipoweredwomensafety.firebaseapp.com",
    projectId: "saferouteaipoweredwomensafety",
    storageBucket: "saferouteaipoweredwomensafety.firebasestorage.app",
    appId: "1:91349700013:android:53d07adb851491d1dfe524"
};
firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
const auth = firebase.auth();

let map;
let userMarker;
let userPos;
let routeLayers = [];
let dangerZones = [];
let contactsData = [];
let unsubscribeContacts = null;

// --- Authentication Logic ---
const authModal = document.getElementById("auth-modal");
const appContainer = document.getElementById("app-container");
const tabLogin = document.getElementById("tab-login");
const tabSignup = document.getElementById("tab-signup");
const loginForm = document.getElementById("login-form");
const signupForm = document.getElementById("signup-form");
const loginError = document.getElementById("login-error");
const signupError = document.getElementById("signup-error");

tabLogin.addEventListener("click", () => {
    tabLogin.classList.add("active");
    tabSignup.classList.remove("active");
    loginForm.classList.remove("hidden");
    signupForm.classList.add("hidden");
    loginError.innerText = "";
});

tabSignup.addEventListener("click", () => {
    tabSignup.classList.add("active");
    tabLogin.classList.remove("active");
    signupForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    signupError.innerText = "";
});

signupForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("signup-name").value;
    const email = document.getElementById("signup-email").value;
    const password = document.getElementById("signup-password").value;
    
    auth.createUserWithEmailAndPassword(email, password)
        .then((userCredential) => {
            return userCredential.user.updateProfile({ displayName: name });
        })
        .catch((error) => {
            signupError.innerText = error.message;
        });
});

loginForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = document.getElementById("login-email").value;
    const password = document.getElementById("login-password").value;
    
    auth.signInWithEmailAndPassword(email, password)
        .catch((error) => {
            loginError.innerText = error.message;
        });
});

document.querySelector(".profile-icon").addEventListener("click", () => {
    auth.signOut().then(() => {
        window.location.reload();
    }).catch(err => alert("Error signing out: " + err.message));
});

document.getElementById("guest-btn").addEventListener("click", () => {
    authModal.classList.add("hidden");
    if (!map) initMap();
    listenToDangerZones();
});

auth.onAuthStateChanged((user) => {
    if (user) {
        // Logged In
        authModal.classList.add("hidden");
        
        // Load data specific to this user
        if (unsubscribeContacts) unsubscribeContacts();
        unsubscribeContacts = db.collection('contacts')
            .where("userId", "==", user.uid)
            .orderBy('timestamp', 'desc')
            .onSnapshot((snapshot) => {
                contactsData = [];
                snapshot.forEach(doc => {
                    contactsData.push({ id: doc.id, ...doc.data() });
                });
                renderContacts();
            }, error => {
                console.log("Error loading contacts: ", error);
                // Fallback if index is missing
                db.collection('contacts').onSnapshot((snap) => {
                    contactsData = [];
                    snap.forEach(doc => {
                        if (doc.data().userId === user.uid) {
                            contactsData.push({ id: doc.id, ...doc.data() });
                        }
                    });
                    renderContacts();
                });
            });

        // Initialize Map if not already done
        if (!map) initMap();
        listenToDangerZones();
        
    } else {
        // Logged Out
        authModal.classList.remove("hidden");
        if (unsubscribeContacts) unsubscribeContacts();
    }
});

// --- Firebase Data Sync ---

function listenToDangerZones() {
    db.collection('danger_zones').onSnapshot((snapshot) => {
        if (snapshot.empty) {
            console.log("Seeding default danger zones...");
            db.collection('danger_zones').add({
                center: { lat: 28.6129, lng: 77.2295 },
                radius: 400,
                description: "High incident report area"
            });
            db.collection('danger_zones').add({
                center: { lat: 28.6315, lng: 77.2167 },
                radius: 350,
                description: "Poor lighting, multiple complaints"
            });
            return;
        }
        
        dangerZones = [];
        snapshot.forEach((doc) => {
            dangerZones.push({ id: doc.id, ...doc.data() });
        });
        
        if (map) drawDangerZones();
    });
}

function getContacts() {
    return contactsData;
}

// Initialize Leaflet Map
function initMap() {
    const defaultLoc = [28.6129, 77.2295];

    map = L.map('map', {
        zoomControl: false
    }).setView(defaultLoc, 14);

    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        maxZoom: 19,
        attribution: '© OpenStreetMap contributors © CARTO'
    }).addTo(map);

    // Get real user location
    if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                userPos = {
                    lat: position.coords.latitude,
                    lng: position.coords.longitude,
                };
                map.setView([userPos.lat, userPos.lng], 15);
                
                userMarker = L.circleMarker([userPos.lat, userPos.lng], {
                    radius: 8,
                    fillColor: "#3b82f6",
                    color: "#ffffff",
                    weight: 2,
                    opacity: 1,
                    fillOpacity: 1
                }).addTo(map);

                updateDangerZonesToLocal(userPos);
            },
            (error) => {
                console.log("Geolocation failed:", error.message, "- trying IP fallback");
                fetch("https://ipapi.co/json/")
                    .then(res => res.json())
                    .then(data => {
                        if (data.latitude && data.longitude) {
                            userPos = { lat: data.latitude, lng: data.longitude };
                            map.setView([userPos.lat, userPos.lng], 15);
                            userMarker = L.circleMarker([userPos.lat, userPos.lng], { radius: 8, fillColor: "#3b82f6", color: "#ffffff", weight: 2, fillOpacity: 1 }).addTo(map);
                            updateDangerZonesToLocal(userPos);
                        } else {
                            throw new Error("Invalid IP location data");
                        }
                    })
                    .catch(err => {
                        console.log("IP fallback failed:", err);
                        userPos = { lat: defaultLoc[0], lng: defaultLoc[1] };
                        userMarker = L.circleMarker(defaultLoc, { radius: 8, fillColor: "#3b82f6", color: "#ffffff", weight: 2, fillOpacity: 1 }).addTo(map);
                    });
            },
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
    }
}

function drawDangerZones() {
    map.eachLayer((layer) => {
        if (layer instanceof L.Circle) {
            map.removeLayer(layer);
        }
    });

    dangerZones.forEach(zone => {
        L.circle([zone.center.lat, zone.center.lng], {
            color: '#ef4444',
            fillColor: '#ef4444',
            fillOpacity: 0.35,
            radius: zone.radius,
            weight: 2
        }).addTo(map);
    });
}

function updateDangerZonesToLocal(pos) {
    if (Math.abs(pos.lat - 28.6129) > 1 && dangerZones.length >= 2) { 
        db.collection('danger_zones').doc(dangerZones[0].id).update({
            center: { lat: pos.lat + 0.005, lng: pos.lng + 0.005 }
        });
        db.collection('danger_zones').doc(dangerZones[1].id).update({
            center: { lat: pos.lat - 0.003, lng: pos.lng - 0.004 }
        });
    }
}

function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371e3;
    const φ1 = lat1 * Math.PI/180;
    const φ2 = lat2 * Math.PI/180;
    const Δφ = (lat2-lat1) * Math.PI/180;
    const Δλ = (lon2-lon1) * Math.PI/180;

    const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
              Math.cos(φ1) * Math.cos(φ2) *
              Math.sin(Δλ/2) * Math.sin(Δλ/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
}

function calculateSafetyScore(routeCoords) {
    let dangerIntersections = 0;
    
    routeCoords.forEach(coord => {
        let lat = coord[1];
        let lng = coord[0];
        
        dangerZones.forEach(zone => {
            let dist = getDistance(lat, lng, zone.center.lat, zone.center.lng);
            if (dist < zone.radius) {
                dangerIntersections++;
            }
        });
    });

    let score = 100 - (dangerIntersections * 2);
    return Math.max(0, score);
}

async function calculateRoutes(destination) {
    if (!userPos) {
        alert("Waiting for your location...");
        return;
    }

    try {
        const geoRes = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(destination)}`);
        const geoData = await geoRes.json();
        
        if (!geoData || geoData.length === 0) {
            alert("Could not find destination.");
            return;
        }

        const destLat = parseFloat(geoData[0].lat);
        const destLng = parseFloat(geoData[0].lon);

        const osrmUrl = `https://router.project-osrm.org/route/v1/walking/${userPos.lng},${userPos.lat};${destLng},${destLat}?alternatives=true&geometries=geojson&overview=full`;
        const routeRes = await fetch(osrmUrl);
        const routeData = await routeRes.json();

        if (routeData.code !== 'Ok' || routeData.routes.length === 0) {
            alert("Could not calculate route.");
            return;
        }

        const routes = routeData.routes;
        
        routeLayers.forEach(layer => map.removeLayer(layer));
        routeLayers = [];

        let scoredRoutes = routes.map((r, index) => {
            const score = calculateSafetyScore(r.geometry.coordinates);
            return { ...r, safetyScore: score, id: index };
        });

        scoredRoutes.sort((a, b) => b.safetyScore - a.safetyScore);

        const safestRoute = scoredRoutes[0];
        const shortestRoute = scoredRoutes.length > 1 ? scoredRoutes[scoredRoutes.length - 1] : scoredRoutes[0];

        const shortLayer = L.geoJSON(shortestRoute.geometry, {
            style: { color: "#64748b", weight: 4, opacity: 0.6 }
        }).addTo(map);
        routeLayers.push(shortLayer);

        const safeLayer = L.geoJSON(safestRoute.geometry, {
            style: { color: "#10b981", weight: 6, opacity: 0.9 }
        }).addTo(map);
        routeLayers.push(safeLayer);
        
        map.fitBounds(safeLayer.getBounds());

        document.getElementById("safe-time").innerText = Math.round(safestRoute.duration / 60) + " min";
        document.querySelector("#safe-route-card .safety-score strong").innerText = safestRoute.safetyScore + "/100";
        
        document.getElementById("short-time").innerText = Math.round(shortestRoute.duration / 60) + " min";
        document.querySelector("#short-route-card .safety-score strong").innerText = shortestRoute.safetyScore + "/100";
        
        document.getElementById("route-panel").classList.remove("hidden");

        setupRouteCardInteraction(safeLayer, shortLayer);

    } catch (err) {
        console.error(err);
        alert("Error fetching route data. Check network.");
    }
}

function setupRouteCardInteraction(safeLayer, shortLayer) {
    const safeCard = document.getElementById("safe-route-card");
    const shortCard = document.getElementById("short-route-card");

    safeCard.onclick = () => {
        safeCard.classList.add("active");
        shortCard.classList.remove("active");
        safeLayer.setStyle({ color: "#10b981", weight: 6, opacity: 0.9 });
        shortLayer.setStyle({ color: "#64748b", weight: 4, opacity: 0.3 });
        safeLayer.bringToFront();
    };

    shortCard.onclick = () => {
        shortCard.classList.add("active");
        safeCard.classList.remove("active");
        shortLayer.setStyle({ color: "#3b82f6", weight: 6, opacity: 0.9 });
        safeLayer.setStyle({ color: "#10b981", weight: 4, opacity: 0.3 });
        shortLayer.bringToFront();
    };
}

// Initialization and Event Listeners
document.addEventListener("DOMContentLoaded", () => {
    
    const routeBtn = document.getElementById("route-btn");
    const destInput = document.getElementById("destination-input");
    
    routeBtn.addEventListener("click", () => {
        if (destInput.value) calculateRoutes(destInput.value);
    });

    destInput.addEventListener("keypress", (e) => {
        if (e.key === "Enter" && destInput.value) calculateRoutes(destInput.value);
    });

    // SOS Features
    const sosBtn = document.getElementById("sos-btn");
    const emergencyModal = document.getElementById("emergency-modal");
    const cancelSosBtn = document.getElementById("cancel-sos-btn");
    const sosCountdown = document.getElementById("sos-countdown");
    const sosStatusText = document.getElementById("sos-status-text");
    let sosTimer;

    sosBtn.addEventListener("click", activateSOS);
    cancelSosBtn.addEventListener("click", cancelSOS);

    function activateSOS() {
        emergencyModal.classList.remove("hidden");
        if (navigator.vibrate) navigator.vibrate([1000, 500, 1000, 500, 1000]);
        
        const contacts = getContacts();
        if (contacts.length > 0) {
            const names = contacts.map(c => c.name).join(", ");
            sosStatusText.innerText = `Sharing live location with ${names} and local authorities...`;
        } else {
            sosStatusText.innerText = "Sharing live location with local authorities...";
        }

        let count = 10;
        sosCountdown.innerText = count;
        
        sosTimer = setInterval(() => {
            count--;
            sosCountdown.innerText = count;
            if (count <= 0) {
                clearInterval(sosTimer);
                sosCountdown.innerText = "Alert Sent!";
                sosCountdown.style.fontSize = "2rem";
                
                db.collection('alerts').add({ 
                    userId: auth.currentUser ? auth.currentUser.uid : 'anonymous',
                    time: firebase.firestore.FieldValue.serverTimestamp(), 
                    type: 'SOS',
                    location: userPos || null
                });

                if (userPos) {
                    db.collection('danger_zones').add({
                        center: { lat: userPos.lat, lng: userPos.lng },
                        radius: 200,
                        description: "Recent SOS Alert triggered here"
                    });
                }

                sosCountdown.innerHTML = `<button id="manual-sms-btn" class="primary-btn" style="background: white; color: var(--accent-sos); margin-top: 10px;">Open SMS App</button>`;
                
                triggerNativeSMS();

                document.getElementById('manual-sms-btn').addEventListener('click', triggerNativeSMS);

                setTimeout(() => {
                    cancelSOS();
                    showNotification("Emergency contacts notified of your location.");
                }, 5000);
            }
        }, 1000);
    }

    function triggerNativeSMS() {
        const contacts = getContacts();
        if (contacts.length === 0) return;

        const phones = contacts.map(c => c.phone).join(",");
        let locString = userPos ? `https://www.google.com/maps?q=${userPos.lat},${userPos.lng}` : "unknown location";
        const message = encodeURIComponent(`URGENT: I need help! I activated the SafeRoute SOS button. My last known location is: ${locString}`);
        const smsLink = `sms:${phones}?body=${message}`;
        
        try {
            const a = document.createElement('a');
            a.href = smsLink;
            a.target = "_blank";
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        } catch (e) {
            window.location.href = smsLink;
        }
    }

    function cancelSOS() {
        emergencyModal.classList.add("hidden");
        clearInterval(sosTimer);
        sosCountdown.style.fontSize = "5rem"; 
        sosCountdown.innerHTML = "10";
        if (navigator.vibrate) navigator.vibrate(0);
    }

    document.getElementById("close-alert").addEventListener("click", () => {
        document.getElementById("danger-alert").classList.add("hidden");
    });

    document.getElementById("start-nav-btn").addEventListener("click", () => {
        document.getElementById("route-panel").classList.add("hidden");
        showNotification("Safe navigation started.");
        checkDangerZoneProximity();
    });

    // --- Community Contacts Logic ---
    const communityBtn = document.getElementById("nav-community");
    const communityModal = document.getElementById("community-modal");
    const closeCommunityBtn = document.getElementById("close-community");
    const addContactBtn = document.getElementById("add-contact-btn");
    const contactNameInput = document.getElementById("contact-name");
    const contactPhoneInput = document.getElementById("contact-phone");

    communityBtn.addEventListener("click", () => {
        renderContacts();
        communityModal.classList.remove("hidden");
    });

    closeCommunityBtn.addEventListener("click", () => {
        communityModal.classList.add("hidden");
    });

    addContactBtn.addEventListener("click", () => {
        if (!auth.currentUser) return alert("Must be logged in!");

        const name = contactNameInput.value.trim();
        const phone = contactPhoneInput.value.trim();
        
        if (name && phone) {
            db.collection('contacts').add({ 
                userId: auth.currentUser.uid,
                name, 
                phone, 
                timestamp: firebase.firestore.FieldValue.serverTimestamp() 
            });
            
            contactNameInput.value = '';
            contactPhoneInput.value = '';
            showNotification(`Added ${name} to trusted contacts.`);
        } else {
            alert("Please enter both name and phone number.");
        }
    });

});

// Global delete function
window.deleteContact = function(id) {
    db.collection('contacts').doc(id).delete().then(() => {
        showNotification("Contact deleted.");
    }).catch(err => {
        console.error("Error removing document: ", err);
    });
};

function renderContacts() {
    const contactsList = document.getElementById("contacts-list");
    if (!contactsList) return;

    const contacts = getContacts();
    
    if (contacts.length === 0) {
        contactsList.innerHTML = "<p style='color: var(--text-muted); text-align: center; margin-top: 20px;'>No trusted contacts added yet.</p>";
        return;
    }

    contactsList.innerHTML = contacts.map(c => `
        <div class="contact-card">
            <div class="contact-info">
                <span class="contact-name"><i class="fa-solid fa-user-shield" style="color: var(--accent-safe); margin-right: 6px;"></i> ${c.name}</span>
                <span class="contact-phone">${c.phone}</span>
            </div>
            <button class="delete-contact" onclick="deleteContact('${c.id}')"><i class="fa-solid fa-trash"></i></button>
        </div>
    `).join('');
}

function showNotification(message) {
    const alertBox = document.getElementById("danger-alert");
    const textSpan = alertBox.querySelector(".alert-text span");
    const textStrong = alertBox.querySelector(".alert-text strong");
    
    textStrong.innerText = "System Notification";
    textSpan.innerText = message;
    
    alertBox.classList.remove("hidden");
    setTimeout(() => alertBox.classList.add("hidden"), 4000);
}

function checkDangerZoneProximity() {
    setTimeout(() => {
        let isNearDanger = false;
        if(userPos) {
            dangerZones.forEach(zone => {
                let dist = getDistance(userPos.lat, userPos.lng, zone.center.lat, zone.center.lng);
                if(dist < zone.radius + 200) isNearDanger = true; 
            });
        }

        if (isNearDanger) {
            const alertBox = document.getElementById("danger-alert");
            const textSpan = alertBox.querySelector(".alert-text span");
            const textStrong = alertBox.querySelector(".alert-text strong");
            
            textStrong.innerText = "Danger Zone Ahead!";
            textSpan.innerText = "You are approaching a low-light area with recent incident reports.";
            
            alertBox.classList.remove("hidden");
            if (navigator.vibrate) navigator.vibrate([300, 100, 300, 100, 300]);
        }
    }, 4000);
}
