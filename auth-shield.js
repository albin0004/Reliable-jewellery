/**
 * Reliable Jewellery — Auth Shield Middleware
 * Enforces Firebase sign-in and approved_users email whitelist across all protected pages,
 * blocking direct URL access and Back/Forward history (bfcache) restoration after sign-out,
 * while preserving staff shared links (Overtime #/record & #/employee, Gold Loss ?share=).
 */

const AUTH_CACHE_APPROVED_KEY = 'rj_user_approved';
const AUTH_CACHE_EMAIL_KEY = 'rj_user_approved_email';
const AUTH_CACHE_TS_KEY = 'rj_user_approved_at';
const AUTH_REVALIDATE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const PROTECTED_FOLDERS = [
    'quotation',
    'price-list',
    'catalog',
    'gold-converter',
    'tools',
    'diamond',
    'narration',
    'price-tracker',
    'gold loss',
    'manufacturing-stock',
    'order-update',
    'overtime',
    'invoice',
    'loss',
    'weekly cleaning'
];

function getDecodedLowerPath() {
    try {
        return decodeURIComponent(window.location.pathname).toLowerCase();
    } catch (e) {
        return window.location.pathname.toLowerCase();
    }
}

function getRootPath() {
    const rawPath = getDecodedLowerPath();
    const parts = rawPath.split('/').filter(Boolean);
    const hasFileExt = !rawPath.endsWith('/') && parts.length > 0 && parts[parts.length - 1].includes('.');
    const dirParts = hasFileExt ? parts.slice(0, -1) : parts;
    const folderIndex = dirParts.findIndex(part => PROTECTED_FOLDERS.includes(part));
    if (folderIndex === -1) return './';
    const depth = dirParts.length - folderIndex;
    return '../'.repeat(depth);
}

function isAuthBypassedRoute() {
    const path = getDecodedLowerPath();
    if (path.endsWith('/login.html') || path.endsWith('/access-denied.html') || path === 'login.html' || path === 'access-denied.html') {
        return true;
    }
    if (window.location.protocol === 'file:') {
        return true;
    }
    // Preserve Gold Loss read-only shared links for staff/viewers (require non-trivial share token)
    if (path.includes('/gold loss')) {
        const shareVal = (new URLSearchParams(window.location.search).get('share') || '').trim();
        if (shareVal.length > 10) {
            return true;
        }
    }
    // Preserve Overtime staff attendance punch links (exact #/record or #/employee routes only)
    if (path.includes('/overtime')) {
        const cleanHash = window.location.hash.toLowerCase().split('?')[0].replace(/\/+$/, '');
        if (cleanHash === '#/record' || cleanHash === '#/employee') {
            return true;
        }
    }
    return false;
}

function addCloak() {
    if (document.getElementById('auth-cloak')) return;
    const style = document.createElement('style');
    style.id = 'auth-cloak';
    style.textContent = 'body { display: none !important; }';
    (document.head || document.documentElement).appendChild(style);
}

function removeCloak() {
    const cloak = document.getElementById('auth-cloak');
    if (cloak) {
        cloak.remove();
    }
}

function clearApprovedCache() {
    try {
        localStorage.removeItem(AUTH_CACHE_APPROVED_KEY);
        localStorage.removeItem(AUTH_CACHE_EMAIL_KEY);
        localStorage.removeItem(AUTH_CACHE_TS_KEY);
    } catch (e) {}
}

function setApprovedCache(email) {
    try {
        localStorage.setItem(AUTH_CACHE_APPROVED_KEY, 'true');
        localStorage.setItem(AUTH_CACHE_EMAIL_KEY, email);
        localStorage.setItem(AUTH_CACHE_TS_KEY, String(Date.now()));
    } catch (e) {}
}

function hasApprovedCacheForEmail(email) {
    try {
        if (localStorage.getItem(AUTH_CACHE_APPROVED_KEY) !== 'true') return false;
        const cachedEmail = localStorage.getItem(AUTH_CACHE_EMAIL_KEY);
        return Boolean(cachedEmail && cachedEmail === email);
    } catch (e) {
        return false;
    }
}

function hasFreshApprovalCache(email) {
    try {
        if (!hasApprovedCacheForEmail(email)) return false;
        const ts = parseInt(localStorage.getItem(AUTH_CACHE_TS_KEY) || '0', 10);
        return Boolean(ts && (Date.now() - ts) < AUTH_REVALIDATE_TTL_MS);
    } catch (e) {
        return false;
    }
}

function redirectToLogin() {
    addCloak();
    const currentUrl = window.location.href;
    const root = getRootPath();
    window.location.replace(root + 'login.html?redirect=' + encodeURIComponent(currentUrl));
}

function redirectToAccessDenied(email) {
    addCloak();
    const root = getRootPath();
    window.location.replace(root + 'access-denied.html?email=' + encodeURIComponent(email || ''));
}

// 1. Immediately cloak protected pages until Firebase Auth confirms an active, approved session
(function () {
    if (isAuthBypassedRoute()) {
        return;
    }
    addCloak();
})();

// 2. Enforce authentication, whitelist verification, and history/bfcache protection
(function () {
    const path = getDecodedLowerPath();
    if (path.endsWith('/login.html') || path.endsWith('/access-denied.html') || path === 'login.html' || path === 'access-denied.html') {
        return;
    }

    if (window.location.protocol === 'file:') {
        console.warn('Auth Shield: Running under file:// protocol. Bypassing auth for local file access.');
        removeCloak();
        return;
    }

    if (typeof firebase === 'undefined' || !firebase.auth) {
        return;
    }

    let authVerifiedForUid = null;
    let hasResolvedInitialAuth = false;
    let isVerifyingSession = false;
    let isRedirecting = false;

    async function verifyUserSession(user, forceServerCheck = false) {
        if (isAuthBypassedRoute()) {
            removeCloak();
            return;
        }

        if (!user) {
            authVerifiedForUid = null;
            clearApprovedCache();
            if (!isRedirecting) {
                isRedirecting = true;
                redirectToLogin();
            }
            return;
        }

        const email = (user.email || '').toLowerCase();
        if (!email) {
            authVerifiedForUid = null;
            clearApprovedCache();
            if (!isRedirecting) {
                isRedirecting = true;
                redirectToAccessDenied('');
            }
            return;
        }

        if (!forceServerCheck && authVerifiedForUid === user.uid && hasApprovedCacheForEmail(email)) {
            removeCloak();
            return;
        }

        if (typeof firebase.firestore !== 'function') {
            if (hasApprovedCacheForEmail(email)) {
                authVerifiedForUid = user.uid;
                removeCloak();
            } else if (!isRedirecting) {
                isRedirecting = true;
                redirectToLogin();
            }
            return;
        }

        isVerifyingSession = true;
        try {
            const db = firebase.firestore();
            const docRef = db.collection('approved_users').doc(email);

            // Persistent fast path: keep signed-in approved users active across browser close/reopen
            // until explicit sign-out or server-confirmed whitelist removal.
            if (hasApprovedCacheForEmail(email)) {
                authVerifiedForUid = user.uid;
                removeCloak();
                if (forceServerCheck || !hasFreshApprovalCache(email)) {
                    docRef.get({ source: 'server' }).then((serverDoc) => {
                        if (serverDoc.exists) {
                            setApprovedCache(email);
                        } else {
                            authVerifiedForUid = null;
                            clearApprovedCache();
                            firebase.auth().signOut().catch(() => {}).finally(() => {
                                if (!isRedirecting) {
                                    isRedirecting = true;
                                    redirectToAccessDenied(user.email);
                                }
                            });
                        }
                    }).catch(() => {});
                }
                return;
            }

            if (!forceServerCheck) {
                let cachedDoc = null;
                try {
                    cachedDoc = await docRef.get({ source: 'cache' });
                } catch (cacheErr) {
                    cachedDoc = null;
                }

                if (cachedDoc && cachedDoc.exists) {
                    authVerifiedForUid = user.uid;
                    setApprovedCache(email);
                    removeCloak();
                    docRef.get({ source: 'server' }).then((serverDoc) => {
                        if (serverDoc.exists) {
                            setApprovedCache(email);
                        } else {
                            authVerifiedForUid = null;
                            clearApprovedCache();
                            firebase.auth().signOut().catch(() => {}).finally(() => {
                                if (!isRedirecting) {
                                    isRedirecting = true;
                                    redirectToAccessDenied(user.email);
                                }
                            });
                        }
                    }).catch(() => {});
                    return;
                }
            }

            const serverDoc = await docRef.get({ source: forceServerCheck ? 'server' : 'default' });
            if (serverDoc.exists) {
                authVerifiedForUid = user.uid;
                setApprovedCache(email);
                removeCloak();
            } else {
                authVerifiedForUid = null;
                clearApprovedCache();
                if (!isRedirecting) {
                    isRedirecting = true;
                    redirectToAccessDenied(user.email);
                }
            }
        } catch (error) {
            console.error('Auth Shield verification error:', error);
            if (hasApprovedCacheForEmail(email)) {
                authVerifiedForUid = user.uid;
                removeCloak();
            } else if (!isRedirecting) {
                isRedirecting = true;
                redirectToLogin();
            }
        } finally {
            isVerifyingSession = false;
        }
    }

    firebase.auth().onAuthStateChanged((user) => {
        hasResolvedInitialAuth = true;
        void verifyUserSession(user, false);
    });

    // Cloak page before storing in bfcache so Back/Forward never flashes protected UI
    window.addEventListener('pagehide', () => {
        if (!isAuthBypassedRoute()) {
            addCloak();
        }
    });

    // Block Back/Forward cache (bfcache) restoration after sign-out
    window.addEventListener('pageshow', (event) => {
        if (isAuthBypassedRoute()) {
            removeCloak();
            return;
        }
        const currentUser = firebase.auth().currentUser;
        if (event.persisted) {
            addCloak();
            authVerifiedForUid = null;
            if (!currentUser || localStorage.getItem(AUTH_CACHE_APPROVED_KEY) !== 'true') {
                clearApprovedCache();
                if (!isRedirecting) {
                    isRedirecting = true;
                    redirectToLogin();
                }
            } else {
                void verifyUserSession(currentUser, true);
            }
            return;
        }

        if (hasResolvedInitialAuth && !isVerifyingSession) {
            if (!currentUser || localStorage.getItem(AUTH_CACHE_APPROVED_KEY) !== 'true') {
                addCloak();
                authVerifiedForUid = null;
                clearApprovedCache();
                if (!isRedirecting) {
                    isRedirecting = true;
                    redirectToLogin();
                }
            } else if (authVerifiedForUid === currentUser.uid) {
                removeCloak();
            }
        }
    });

    function enforceOnRouteOrFocusChange() {
        if (isAuthBypassedRoute()) {
            removeCloak();
            return;
        }
        if (!hasResolvedInitialAuth || isVerifyingSession) return;
        const currentUser = firebase.auth().currentUser;
        if (!currentUser || localStorage.getItem(AUTH_CACHE_APPROVED_KEY) !== 'true') {
            addCloak();
            authVerifiedForUid = null;
            clearApprovedCache();
            if (!isRedirecting) {
                isRedirecting = true;
                redirectToLogin();
            }
        }
    }

    // Re-enforce auth if hash or history state changes away from staff punch route
    window.addEventListener('hashchange', enforceOnRouteOrFocusChange);
    window.addEventListener('popstate', enforceOnRouteOrFocusChange);

    // Sign out across tabs immediately locks every open tab
    window.addEventListener('storage', (event) => {
        if (isAuthBypassedRoute()) return;
        if ((event.key === AUTH_CACHE_APPROVED_KEY && event.newValue !== 'true') || event.key === null) {
            addCloak();
            authVerifiedForUid = null;
            if (!isRedirecting) {
                isRedirecting = true;
                redirectToLogin();
            }
        }
    });

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            enforceOnRouteOrFocusChange();
        }
    });
})();
