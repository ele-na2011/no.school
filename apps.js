import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  getRedirectResult,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  deleteObject,
  getBlob,
  getStorage,
  ref as storageRef,
  uploadBytesResumable
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js";

// Paste your Firebase config from Project Settings here:
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
  apiKey: "AIzaSyAPXHEj5Yxqk4HwTsa015DVK1t1Iekow-k",
  authDomain: "sundaydoodles-ee38a.firebaseapp.com",
  projectId: "sundaydoodles-ee38a",
  storageBucket: "sundaydoodles-ee38a.firebasestorage.app",
  messagingSenderId: "1087115008798",
  appId: "1:1087115008798:web:fbb3d50318d1f3876a470f",
  measurementId: "G-GQWMQBL27N"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const storage = getStorage(app);
const provider = new GoogleAuthProvider();

const userDataSources = new Map();
let activeUserDataUid = null;

function getUserStorageKey(key, uid = window.currentUser?.uid) {
    return uid ? `${key}::${uid}` : key;
}

function readUserStoredJson(key, fallback, uid) {
    try {
        const raw = localStorage.getItem(getUserStorageKey(key, uid));
        return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
        console.error(`Could not read saved data for ${key}:`, error);
        return fallback;
    }
}

function readLegacyStoredJson(key, fallback) {
    try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (error) {
        console.error(`Could not read legacy data for ${key}:`, error);
        return fallback;
    }
}

function readLegacyStoredValue(key, fallback) {
    return localStorage.getItem(key) || fallback;
}

function writeUserStoredJson(key, value) {
    localStorage.setItem(getUserStorageKey(key), JSON.stringify(value));
}

function reportUserDataError(message, error) {
    console.error(message, error);
    showFriendFeedback(`${message} ${error.message}`, true);
}

function registerUserDataSource(id, key, read, apply, readLegacy = () => read()) {
    const source = { id, key, read, apply, readLegacy, readyUid: null, unsubscribe: null, timer: null, pendingData: null };
    userDataSources.set(id, source);

    if (activeUserDataUid && window.currentUser?.uid === activeUserDataUid) {
        connectUserDataSource(source, window.currentUser);
    }
}

function connectUserDataSource(source, user) {
    if (source.unsubscribe) source.unsubscribe();
    source.readyUid = null;
    let initializingMissingDocument = false;
    const dataRef = doc(db, "users", user.uid, "appData", source.id);

    source.unsubscribe = onSnapshot(dataRef, async (snapshot) => {
        if (activeUserDataUid !== user.uid || window.currentUser?.uid !== user.uid) return;
        // Do not let this tab's optimistic Firestore echo overwrite its live local state.
        if (snapshot.metadata.hasPendingWrites) return;

        if (!snapshot.exists()) {
            if (initializingMissingDocument) return;
            initializingMissingDocument = true;
            const initialData = source.readLegacy();
            source.apply(initialData);
            const migratedData = source.read();
            try {
                await setDoc(dataRef, { value: migratedData, updatedAt: serverTimestamp() });
                if (activeUserDataUid !== user.uid) return;
                source.readyUid = user.uid;
                if (JSON.stringify(source.read()) !== JSON.stringify(migratedData)) queueUserDataSave(source.id, source.read());
            } catch (error) {
                initializingMissingDocument = false;
                source.readyUid = user.uid;
                reportUserDataError(`Could not migrate ${source.id} to your Google account:`, error);
            }
            return;
        }

        const remoteData = snapshot.data().value;
        source.readyUid = user.uid;
        if (JSON.stringify(source.read()) !== JSON.stringify(remoteData)) {
            source.apply(remoteData);
        }
    }, (error) => {
        reportUserDataError(`Could not sync ${source.id} with your Google account:`, error);
    });
}

function activateUserDataSources(user) {
    for (const source of userDataSources.values()) {
        if (source.unsubscribe) {
            source.unsubscribe();
            source.unsubscribe = null;
        }
        if (source.timer) {
            clearTimeout(source.timer);
            source.timer = null;
        }
        source.readyUid = null;
    }

    activeUserDataUid = user?.uid || null;
    if (!user) {
        for (const source of userDataSources.values()) {
            source.apply(source.readLegacy());
        }
        return;
    }

    for (const source of userDataSources.values()) {
        connectUserDataSource(source, user);
    }
}

function queueUserDataSave(id, data) {
    const source = userDataSources.get(id);
    const user = window.currentUser;
    if (!source || !user || source.readyUid !== user.uid || activeUserDataUid !== user.uid) return;

    source.pendingData = JSON.parse(JSON.stringify(data));
    if (source.timer) clearTimeout(source.timer);
    source.timer = setTimeout(async () => {
        source.timer = null;
        if (source.readyUid !== user.uid || activeUserDataUid !== user.uid) return;
        try {
            await setDoc(doc(db, "users", user.uid, "appData", id), {
                value: source.pendingData,
                updatedAt: serverTimestamp()
            });
        } catch (error) {
            reportUserDataError(`Could not save ${id} to your Google account:`, error);
        }
    }, 650);
}

function dispatchAuthState(user) {
    setTimeout(() => {
        if ((window.currentUser?.uid || null) !== (user?.uid || null)) return;
        window.dispatchEvent(new CustomEvent("pomodoro-auth-state", { detail: { user } }));
    }, 0);
}

window.addEventListener("pomodoro-auth-state", (event) => {
    activateUserDataSources(event.detail.user);
});

const googleLoginBtn = document.getElementById("googleLoginBtn");
const userProfilePill = document.getElementById("userProfilePill");
const userAvatar = document.getElementById("userAvatar");
const userName = document.getElementById("userName");
const googleLogoutBtn = document.getElementById("googleLogoutBtn");
const googleLoginStatus = document.getElementById("googleLoginStatus");
const friendsSignedOutMsg = document.getElementById("friendsSignedOutMsg");
const friendsInteractiveArea = document.getElementById("friendsInteractiveArea");
const selectedFriendCard = document.getElementById("selectedFriendCard");
const friendStatusForm = document.getElementById("friendStatusForm");
const toggleFriendStatusEditor = document.getElementById("toggleFriendStatusEditor");
const friendStatusMessageInput = document.getElementById("friendStatusMessageInput");
const friendPresenceInput = document.getElementById("friendPresenceInput");
const friendStatusFeedback = document.getElementById("friendStatusFeedback");
const friendCurrentStatusMessage = document.getElementById("friendCurrentStatusMessage");
const friendCurrentPresence = document.getElementById("friendCurrentPresence");
const addFriendForm = document.getElementById("addFriendForm");
const friendEmailInput = document.getElementById("friendEmailInput");
const friendFeedbackMsg = document.getElementById("friendFeedbackMsg");
const createFriendInviteButton = document.getElementById("createFriendInviteButton");
const friendInviteLinkOutput = document.getElementById("friendInviteLinkOutput");
const friendInviteFeedback = document.getElementById("friendInviteFeedback");
const incomingFriendRequestsSection = document.getElementById("incomingFriendRequestsSection");
const incomingFriendRequestsList = document.getElementById("incomingFriendRequests");
const outgoingFriendRequestsSection = document.getElementById("outgoingFriendRequestsSection");
const outgoingFriendRequestsList = document.getElementById("outgoingFriendRequests");
const bellDropdown = document.getElementById("notif-dropdown");
const bellDot = document.getElementById("notif-dot");
const defaultFriendsSignedOutMessage = friendsSignedOutMsg.textContent;
let pendingFriendInvite = "";

const friendInviteEmail = new URLSearchParams(window.location.search).get("friendInvite");
if (friendInviteEmail) {
    const email = friendInviteEmail.trim().toLowerCase();
    const emailInput = document.createElement("input");
    emailInput.type = "email";
    emailInput.value = email;
    if (email.length <= 254 && emailInput.checkValidity()) {
        pendingFriendInvite = email;
        friendEmailInput.value = email;
        friendsSignedOutMsg.textContent = `${email} invited you to study together. Sign in, then send them a friend request.`;
    }
}

document.addEventListener("click", (event) => {
    if (selectedFriendCard.hidden) return;
    if (event.target.closest("#selectedFriendCard, #friendsAvatarRow")) return;
    selectedFriendCard.hidden = true;
});

// Store current user globally so To-Do, Friends, and Courses can use it later
window.currentUser = null;
let incomingFriendRequests = [];
let outgoingFriendRequests = [];
let currentFriendUids = new Set();
let unsubRequests = null;
let unsubOutgoingRequests = null;
let unsubFriends = null;
let unsubOwnProfile = null;
let unsubActiveFriendProfile = null;
let userProfileReady = false;
let manualPresence = "online";

const presenceLabels = {
    online: "Online",
    focusing: "Focusing",
    away: "Away"
};

function renderOwnStatus(message, presence) {
    friendCurrentStatusMessage.textContent = message || "No status message set";
    friendCurrentPresence.textContent = presenceLabels[presence] || presenceLabels.online;
    friendCurrentPresence.dataset.presence = presenceLabels[presence] ? presence : "online";
}

toggleFriendStatusEditor.addEventListener("click", () => {
    friendStatusForm.hidden = !friendStatusForm.hidden;
    toggleFriendStatusEditor.setAttribute("aria-expanded", String(!friendStatusForm.hidden));
    toggleFriendStatusEditor.textContent = friendStatusForm.hidden ? "Edit" : "Cancel";
    if (!friendStatusForm.hidden) friendStatusMessageInput.focus();
});

friendStatusForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = window.currentUser;
    if (!user || !userProfileReady) {
        friendStatusFeedback.textContent = "Sign in before saving your status.";
        friendStatusFeedback.classList.add("is-error");
        return;
    }

    manualPresence = friendPresenceInput.value;
    const statusMessage = friendStatusMessageInput.value.trim().slice(0, 80);
    friendStatusFeedback.textContent = "Saving...";
    friendStatusFeedback.classList.remove("is-error");
    try {
        await setDoc(doc(db, "users", user.uid), {
            statusMessage,
            manualPresence,
            presence: isRunning ? "focusing" : manualPresence
        }, { merge: true });
        renderOwnStatus(statusMessage, isRunning ? "focusing" : manualPresence);
        friendStatusFeedback.textContent = "Status saved.";
        friendStatusForm.hidden = true;
        toggleFriendStatusEditor.setAttribute("aria-expanded", "false");
        toggleFriendStatusEditor.textContent = "Edit";
    } catch (error) {
        console.error("Could not save your status:", error);
        friendStatusFeedback.textContent = `Could not save your status: ${error.message}`;
        friendStatusFeedback.classList.add("is-error");
    }
});

createFriendInviteButton.addEventListener("click", async () => {
    const user = window.currentUser;
    if (!user?.email) {
        friendInviteLinkOutput.hidden = true;
        friendInviteFeedback.textContent = "Sign in with Google to create a friend invite link.";
        return;
    }
    if (!userProfileReady) {
        friendInviteLinkOutput.hidden = true;
        friendInviteFeedback.textContent = "Your account is still setting up. Try again in a moment.";
        return;
    }
    if (window.location.protocol !== "https:") {
        friendInviteLinkOutput.hidden = true;
        friendInviteFeedback.textContent = "Open the deployed HTTPS site to create a link that friends can use.";
        return;
    }

    const inviteUrl = new URL(window.location.href);
    inviteUrl.search = "";
    inviteUrl.hash = "";
    inviteUrl.searchParams.set("friendInvite", user.email.toLowerCase());
    friendInviteLinkOutput.value = inviteUrl.href;
    friendInviteLinkOutput.hidden = false;

    if (!navigator.clipboard?.writeText) {
        friendInviteFeedback.textContent = "Link created. Select and copy it from the field above.";
        friendInviteLinkOutput.focus();
        friendInviteLinkOutput.select();
        return;
    }

    try {
        await navigator.clipboard.writeText(inviteUrl.href);
        friendInviteFeedback.textContent = "Invite link copied. Share it with your friend.";
    } catch (error) {
        console.error("Could not copy the friend invite link:", error);
        friendInviteFeedback.textContent = `Link created, but could not copy it automatically: ${error.message}`;
        friendInviteLinkOutput.focus();
        friendInviteLinkOutput.select();
    }
});

googleLoginBtn.addEventListener("click", async () => {
    googleLoginStatus.hidden = true;
    googleLoginBtn.disabled = true;
    try {
        const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
            || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
        if (isMobile) {
            await signInWithRedirect(auth, provider);
        } else {
            await signInWithPopup(auth, provider);
        }
    } catch (error) {
        console.error("Google sign-in error:", error);
        googleLoginStatus.textContent = `Google sign-in failed: ${error.message}`;
        googleLoginStatus.hidden = false;
    } finally {
        googleLoginBtn.disabled = false;
    }
});

getRedirectResult(auth).catch((error) => {
    console.error("Google redirect sign-in error:", error);
    googleLoginStatus.textContent = `Google sign-in failed: ${error.message}`;
    googleLoginStatus.hidden = false;
});

googleLogoutBtn.addEventListener("click", async () => {
    try {
        await signOut(auth);
    } catch (error) {
        console.error("Sign-out error:", error);
    }
});



onAuthStateChanged(auth, async (user) => {
    window.currentUser = user;
    dispatchAuthState(user);
    userProfileReady = false;
    showFriendFeedback("");
    friendStatusFeedback.textContent = "";
    friendStatusFeedback.classList.remove("is-error");

    const friendsAvatarRow = document.getElementById("friendsAvatarRow");
    const sfName = document.getElementById("sfName");
    const sfTimeToday = document.getElementById("sfTimeToday");
    const sfStatusQuote = document.getElementById("sfStatusQuote");
    const sfPresence = document.getElementById("sfPresence");
    const unfriendBtn = document.getElementById("unfriendBtn");
    const closeSelectedFriendCardBtn = document.getElementById("closeSelectedFriendCardBtn");

    const friendProfileSlide = document.getElementById("friendProfileSlide");
    const closeFriendProfileBtn = document.getElementById("closeFriendProfileBtn");
    const fpAvatar = document.getElementById("fpAvatar");
    const fpName = document.getElementById("fpName");
    const fpPresence = document.getElementById("fpPresence");
    const fpStatus = document.getElementById("fpStatus");
    const fpTodayTime = document.getElementById("fpTodayTime");
    const fpTotalLapsed = document.getElementById("fpTotalLapsed");
    const fpSessions = document.getElementById("fpSessions");
    const fpPublicTasks = document.getElementById("fpPublicTasks");

    let activeFriendUid = null;
    let activeFriendData = null;

    const formatFriendSeconds = (secs = 0) => {
        const h = Math.floor(secs / 3600);
        const m = Math.floor((secs % 3600) / 60);
        return `${h}h ${String(m).padStart(2, "0")}m`;
    };

    const updateFriendStatus = (friendData, firstName) => {
        const presence = Object.prototype.hasOwnProperty.call(presenceLabels, friendData.presence)
            ? friendData.presence
            : "online";
        const statusMessage = typeof friendData.statusMessage === "string" && friendData.statusMessage.trim()
            ? friendData.statusMessage.trim()
            : friendData.statusQuote || "Ready to lock in";
        sfName.textContent = friendData.name || firstName;
        sfPresence.textContent = presenceLabels[presence];
        sfPresence.dataset.presence = presence;
        sfStatusQuote.textContent = `"${statusMessage}"`;
        fpName.textContent = friendData.name || "Study Buddy";
        fpPresence.textContent = presenceLabels[presence];
        fpPresence.dataset.presence = presence;
        fpStatus.textContent = statusMessage;
    };

    const closeProjectedProfile = (targetSlideIndex = 0) => {
        carouselViewport.scrollTo({ left: targetSlideIndex * carouselViewport.clientWidth, behavior: "smooth" });
        setTimeout(() => {
            if (friendProfileSlide) friendProfileSlide.hidden = true;
        }, 350);
    };

    // Clicking any top tab (Timer, Courses, Timelapse) also cleanly exits Friend Profile
    document.querySelectorAll(".carouselTab").forEach((tab) => {
        tab.addEventListener("click", () => {
            if (friendProfileSlide && !friendProfileSlide.hidden) {
                closeProjectedProfile(Number(tab.dataset.slide));
            }
        });
    });

    // Clicking anywhere on the mini card (except Unfriend) projects Full Profile
    if (selectedFriendCard) {
        selectedFriendCard.onclick = (e) => {
            if (e.target.closest("#unfriendBtn, #closeSelectedFriendCardBtn") || !activeFriendData) return;

            fpAvatar.src = activeFriendData.photoURL || "caticon.jpg";
            updateFriendStatus(activeFriendData, "Study Buddy");

            const isToday = activeFriendData.todayDate === new Date().toDateString();
            fpTodayTime.textContent = formatFriendSeconds(isToday ? activeFriendData.todaySeconds : 0);
            fpTotalLapsed.textContent = formatFriendSeconds((activeFriendData.totalLapsedMinutes || 0) * 60);
            fpSessions.textContent = activeFriendData.totalSessions || 0;

            fpPublicTasks.replaceChildren();
            const tasks = activeFriendData.publicTasks || [];
            if (tasks.length === 0) {
                const empty = document.createElement("p");
                empty.className = "friendsEmptyText";
                empty.textContent = "No public tasks shared right now.";
                fpPublicTasks.appendChild(empty);
            } else {
                tasks.forEach((t) => {
                    const div = document.createElement("div");
                    div.className = `fpTaskItem ${t.completed ? "done" : ""}`;
                    div.textContent = `${t.completed ? "✓" : "○"} ${t.text}`;
                    fpPublicTasks.appendChild(div);
                });
            }

            friendProfileSlide.hidden = false;
            carouselViewport.scrollTo({ left: 3 * carouselViewport.clientWidth, behavior: "smooth" });
        };
    }

    if (closeSelectedFriendCardBtn) {
        closeSelectedFriendCardBtn.onclick = (e) => {
            e.stopPropagation();
            selectedFriendCard.hidden = true;
        };
    }

    if (closeFriendProfileBtn) {
        closeFriendProfileBtn.onclick = () => closeProjectedProfile(0);
    }

    if (unfriendBtn) {
        unfriendBtn.onclick = async (e) => {
            e.stopPropagation();
            if (!user || !activeFriendUid) return;
            try {
                const batch = writeBatch(db);
                batch.delete(doc(db, "users", user.uid, "friends", activeFriendUid));
                batch.delete(doc(db, "users", activeFriendUid, "friends", user.uid));
                await batch.commit();
                activeFriendUid = null;
                activeFriendData = null;
                selectedFriendCard.hidden = true;
                closeProjectedProfile(0);
                showFriendFeedback("Unfriended.");
            } catch (error) {
                console.error("Could not unfriend this account:", error);
                showFriendFeedback(`Could not unfriend this account: ${error.message}`, true);
            }
        };
    }

    if (unsubRequests) { unsubRequests(); unsubRequests = null; }
    if (unsubOutgoingRequests) { unsubOutgoingRequests(); unsubOutgoingRequests = null; }
    if (unsubFriends) { unsubFriends(); unsubFriends = null; }
    if (unsubOwnProfile) { unsubOwnProfile(); unsubOwnProfile = null; }
    if (unsubActiveFriendProfile) { unsubActiveFriendProfile(); unsubActiveFriendProfile = null; }
    incomingFriendRequests = [];
    outgoingFriendRequests = [];
    currentFriendUids = new Set();
    renderFriendRequests();

    if (user) {
        const displayName = user.displayName || "Student";

        googleLoginBtn.hidden = true;
        userProfilePill.hidden = false;
        userAvatar.src = user.photoURL || "caticon.jpg";
        userName.textContent = displayName.split(" ")[0];

        friendsSignedOutMsg.hidden = true;
        friendsInteractiveArea.hidden = false;

        if (!user.email) {
            showFriendFeedback("Your Google account must have an email address to use Friends.", true);
            return;
        }

        const profile = {
            uid: user.uid,
            name: displayName,
            email: user.email.toLowerCase(),
            photoURL: user.photoURL || "caticon.jpg"
        };
        try {
            await setDoc(doc(db, "users", user.uid), profile, { merge: true });
        } catch (error) {
            console.error("Could not write your Firestore user profile:", error);
            showFriendFeedback(`Could not save your profile: ${error.message}`, true);
            return;
        }

        try {
            await setDoc(doc(db, "userDirectory", user.email.toLowerCase()), {
                ...profile,
                email: user.email.toLowerCase()
            }, { merge: true });
        } catch (error) {
            console.error("Could not register your email for friend lookup:", error);
            showFriendFeedback(`Could not register your email for friend lookup: ${error.message}`, true);
            return;
        }
        if (auth.currentUser?.uid !== user.uid) return;
        userProfileReady = true;
        if (pendingFriendInvite) {
            friendEmailInput.value = pendingFriendInvite;
            showFriendFeedback(pendingFriendInvite === user.email.toLowerCase()
                ? "This invite link points to your own account."
                : "Invite loaded. Click + Add to send a friend request.");
        }
        unsubOwnProfile = onSnapshot(doc(db, "users", user.uid), (snapshot) => {
            if (auth.currentUser?.uid !== user.uid || !snapshot.exists()) return;
            const profileData = snapshot.data();
            const validManualPresence = Object.prototype.hasOwnProperty.call(presenceLabels, profileData.manualPresence)
                ? profileData.manualPresence
                : Object.prototype.hasOwnProperty.call(presenceLabels, profileData.presence) && profileData.presence !== "focusing"
                    ? profileData.presence
                    : "online";
            manualPresence = validManualPresence;
            if (document.activeElement !== friendStatusMessageInput) {
                friendStatusMessageInput.value = typeof profileData.statusMessage === "string"
                    ? profileData.statusMessage.slice(0, 80)
                    : "";
            }
            if (document.activeElement !== friendPresenceInput) {
                friendPresenceInput.value = manualPresence;
            }
            renderOwnStatus(
                typeof profileData.statusMessage === "string" ? profileData.statusMessage.trim() : "",
                Object.prototype.hasOwnProperty.call(presenceLabels, profileData.presence)
                    ? profileData.presence
                    : manualPresence
            );
            if (isRunning && profileData.presence !== "focusing") syncTimerPresence();
        }, (error) => {
            console.error("Could not load your status:", error);
            friendStatusFeedback.textContent = `Could not load your status: ${error.message}`;
        });

        const reqQuery = query(
            collection(db, "friendRequests"),
            where("toUid", "==", user.uid)
        );

        unsubRequests = onSnapshot(reqQuery, (snapshot) => {
            incomingFriendRequests = snapshot.docs
                .map((requestDoc) => ({ id: requestDoc.id, ...requestDoc.data() }))
                .filter((request) => request.status === "pending");
            renderFriendRequests();

            bellDropdown.replaceChildren();
            if (incomingFriendRequests.length === 0) {
                bellDot.hidden = true;
                const emptyMessage = document.createElement("p");
                emptyMessage.className = "notif-empty";
                emptyMessage.textContent = "No nudges or requests yet!";
                bellDropdown.appendChild(emptyMessage);
                return;
            }

            bellDot.hidden = false;
            incomingFriendRequests.forEach((req) => {
                const item = document.createElement("div");
                item.className = "notif-req-row";
                const info = document.createElement("div");
                info.className = "notif-req-info";
                const avatar = document.createElement("img");
                avatar.src = req.fromPhoto || "caticon.jpg";
                avatar.alt = "";
                avatar.referrerPolicy = "no-referrer";
                const text = document.createElement("span");
                text.className = "notif-req-text";
                const senderName = document.createElement("strong");
                senderName.textContent = req.fromName || req.fromEmail;
                text.append(senderName, document.createTextNode(" sent a friend request"));
                info.append(avatar, text);

                const actions = document.createElement("div");
                actions.className = "friendRowActions";
                const acceptButton = document.createElement("button");
                acceptButton.type = "button";
                acceptButton.className = "acceptReqBtn";
                acceptButton.title = "Accept";
                acceptButton.textContent = "✓";
                const declineButton = document.createElement("button");
                declineButton.type = "button";
                declineButton.className = "declineReqBtn";
                declineButton.title = "Decline";
                declineButton.textContent = "×";
                actions.append(acceptButton, declineButton);
                item.append(info, actions);

                acceptButton.addEventListener("click", async (event) => {
                    event.stopPropagation();
                    await respondToFriendRequest(req, "accepted");
                });
                declineButton.addEventListener("click", async (event) => {
                    event.stopPropagation();
                    await respondToFriendRequest(req, "declined");
                });
                bellDropdown.appendChild(item);
            });
        }, (error) => {
            console.error("Could not load incoming friend requests:", error);
            showFriendFeedback(`Could not load incoming requests: ${error.message}`, true);
        });

        const outgoingQuery = query(
            collection(db, "friendRequests"),
            where("fromUid", "==", user.uid)
        );
        unsubOutgoingRequests = onSnapshot(outgoingQuery, (snapshot) => {
            outgoingFriendRequests = snapshot.docs
                .map((requestDoc) => ({ id: requestDoc.id, ...requestDoc.data() }))
                .filter((request) => request.status === "pending");
            renderFriendRequests();
        }, (error) => {
            console.error("Could not load sent friend requests:", error);
            showFriendFeedback(`Could not load sent requests: ${error.message}`, true);
        });

        unsubFriends = onSnapshot(collection(db, "users", user.uid, "friends"), (snapshot) => {
            friendsAvatarRow.replaceChildren();
            currentFriendUids = new Set(snapshot.docs.map((friendDoc) => friendDoc.id));
            if (snapshot.empty) {
                if (unsubActiveFriendProfile) {
                    unsubActiveFriendProfile();
                    unsubActiveFriendProfile = null;
                }
                activeFriendUid = null;
                activeFriendData = null;
                selectedFriendCard.hidden = true;
                const emptyMessage = document.createElement("p");
                emptyMessage.className = "friendsEmptyText";
                emptyMessage.textContent = "No friends yet—enter an email above!";
                friendsAvatarRow.appendChild(emptyMessage);
                return;
            }

            snapshot.forEach((docSnap) => {
                const friend = { uid: docSnap.id, ...docSnap.data() };
                const firstName = (friend.name || "Friend").split(" ")[0];
                const btn = document.createElement("button");
                btn.type = "button";
                btn.className = `friendAvatarItem ${activeFriendUid === friend.uid ? "active" : ""}`;
                const avatar = document.createElement("img");
                avatar.src = friend.photoURL || "caticon.jpg";
                avatar.alt = firstName;
                avatar.referrerPolicy = "no-referrer";
                const name = document.createElement("span");
                name.textContent = firstName;
                btn.append(avatar, name);
                btn.addEventListener("click", async () => {
                    if (activeFriendUid === friend.uid && !selectedFriendCard.hidden) {
                        if (unsubActiveFriendProfile) {
                            unsubActiveFriendProfile();
                            unsubActiveFriendProfile = null;
                        }
                        selectedFriendCard.hidden = true;
                        activeFriendData = null;
                        btn.classList.remove("active");
                        if (unsubActiveFriendProfile) {
                            unsubActiveFriendProfile();
                            unsubActiveFriendProfile = null;
                        }
                        activeFriendUid = null;
                        return;
                    }

                    document.querySelectorAll(".friendAvatarItem").forEach((el) => el.classList.remove("active"));
                    btn.classList.add("active");
                    activeFriendUid = friend.uid;
                    if (unsubActiveFriendProfile) unsubActiveFriendProfile();
                    unsubActiveFriendProfile = onSnapshot(
                        doc(db, "users", friend.uid),
                        (liveSnap) => {
                            if (activeFriendUid !== friend.uid) return;
                            activeFriendData = liveSnap.exists() ? { ...friend, ...liveSnap.data() } : friend;
                            const isToday = activeFriendData.todayDate === new Date().toDateString();
                            sfTimeToday.textContent = `${formatFriendSeconds(isToday ? activeFriendData.todaySeconds : 0)} today`;
                            updateFriendStatus(activeFriendData, firstName);
                            selectedFriendCard.hidden = false;
                            const isProfileOpen = !friendProfileSlide.hidden;
                            if (isProfileOpen) {
                                const isFriendToday = activeFriendData.todayDate === new Date().toDateString();
                                fpAvatar.src = activeFriendData.photoURL || "caticon.jpg";
                                fpTodayTime.textContent = formatFriendSeconds(isFriendToday ? activeFriendData.todaySeconds : 0);
                                fpTotalLapsed.textContent = formatFriendSeconds((activeFriendData.totalLapsedMinutes || 0) * 60);
                                fpSessions.textContent = activeFriendData.totalSessions || 0;
                            }
                        },
                        (error) => {
                            console.error("Could not load friend profile:", error);
                            showFriendFeedback(`Could not load friend profile: ${error.message}`, true);
                        }
                    );
                });
                friendsAvatarRow.appendChild(btn);
            });
        }, (error) => {
            console.error("Could not load your friends:", error);
            showFriendFeedback(`Could not load friends: ${error.message}`, true);
        });
} else {
googleLoginBtn.hidden = false;
userProfilePill.hidden = true;
userAvatar.src = "";
userName.textContent = "";
friendsSignedOutMsg.hidden = false;
friendsSignedOutMsg.textContent = pendingFriendInvite
    ? `${pendingFriendInvite} invited you to study together. Sign in, then send them a friend request.`
    : defaultFriendsSignedOutMessage;
friendsInteractiveArea.hidden = true;
if (selectedFriendCard) selectedFriendCard.hidden = true;
if (friendProfileSlide) friendProfileSlide.hidden = true;
activeFriendUid = null;
bellDot.hidden = true;
bellDropdown.replaceChildren();
const signInMessage = document.createElement("p");
signInMessage.className = "notif-empty";
signInMessage.textContent = "Sign in to see notifications!";
bellDropdown.appendChild(signInMessage);
}
});

function showFriendFeedback(message, isError = false) {
    friendFeedbackMsg.textContent = message;
    friendFeedbackMsg.classList.toggle("is-error", isError);
    friendFeedbackMsg.hidden = !message;
}

function createFriendRow(nameText, detailText, statusText = "") {
    const row = document.createElement("div");
    row.className = "friendRow";

    const identity = document.createElement("div");
    identity.className = "friendIdentity";
    const name = document.createElement("strong");
    name.textContent = nameText;
    const detail = document.createElement("span");
    detail.textContent = detailText;
    identity.append(name, detail);
    row.appendChild(identity);

    if (statusText) {
        const status = document.createElement("span");
        status.className = "friendRequestStatus";
        status.textContent = statusText;
        row.appendChild(status);
    }

    return row;
}

function renderFriendRequests() {
    const pendingIncoming = incomingFriendRequests.filter((request) => request.status === "pending");
    incomingFriendRequestsSection.hidden = pendingIncoming.length === 0;
    incomingFriendRequestsList.replaceChildren();

    pendingIncoming.forEach((request) => {
        const row = createFriendRow(request.fromName || request.fromEmail, request.fromEmail);
        const actions = document.createElement("div");
        actions.className = "friendRequestActions";

        const acceptButton = document.createElement("button");
        acceptButton.type = "button";
        acceptButton.className = "miniPurpleBtn";
        acceptButton.textContent = "Accept";
        acceptButton.addEventListener("click", () => respondToFriendRequest(request, "accepted"));

        const declineButton = document.createElement("button");
        declineButton.type = "button";
        declineButton.className = "friendDeclineBtn";
        declineButton.textContent = "Decline";
        declineButton.addEventListener("click", () => respondToFriendRequest(request, "declined"));

        actions.append(acceptButton, declineButton);
        row.appendChild(actions);
        incomingFriendRequestsList.appendChild(row);
    });

    const visibleOutgoing = outgoingFriendRequests.filter((request) => request.status === "pending");
    outgoingFriendRequestsSection.hidden = visibleOutgoing.length === 0;
    outgoingFriendRequestsList.replaceChildren();

    visibleOutgoing.forEach((request) => {
        outgoingFriendRequestsList.appendChild(
            createFriendRow(request.toName || request.toEmail, request.toEmail, "Pending")
        );
    });
}

async function respondToFriendRequest(request, status) {
    const user = window.currentUser;
    if (!user) return;

    try {
        if (status === "declined") {
            await deleteDoc(doc(db, "friendRequests", request.id));
            showFriendFeedback(`Declined the request from ${request.fromName || request.fromEmail}.`);
            return;
        }

        const batch = writeBatch(db);
        batch.set(doc(db, "users", user.uid, "friends", request.fromUid), {
            uid: request.fromUid,
            name: request.fromName,
            email: request.fromEmail,
            photoURL: request.fromPhoto || "caticon.jpg",
            requestId: request.id
        });
        batch.set(doc(db, "users", request.fromUid, "friends", user.uid), {
            uid: user.uid,
            name: user.displayName || "Student",
            email: user.email,
            photoURL: user.photoURL || "caticon.jpg",
            requestId: request.id
        });
        batch.delete(doc(db, "friendRequests", request.id));
        await batch.commit();
        showFriendFeedback(`You are now friends with ${request.fromName || request.fromEmail}.`);
    } catch (error) {
        console.error("Failed to respond to friend request:", error);
        showFriendFeedback(`Could not update friend request: ${error.message}`, true);
    }
}

addFriendForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const user = window.currentUser;
    if (!user || !user.email) {
        showFriendFeedback("Sign in with Google before sending friend requests.", true);
        return;
    }

    const recipientEmail = friendEmailInput.value.trim().toLowerCase();
    const submitButton = addFriendForm.querySelector('button[type="submit"]');
    submitButton.disabled = true;
    showFriendFeedback("Looking up that Google account...");

    try {
        const directorySnap = await getDoc(doc(db, "userDirectory", recipientEmail));
        if (!directorySnap.exists()) {
            showFriendFeedback("No account is registered with that Google email yet.", true);
            return;
        }

        const recipient = directorySnap.data();
        if (recipient.uid === user.uid) {
            showFriendFeedback("You cannot send a friend request to yourself.", true);
            return;
        }
        if (currentFriendUids.has(recipient.uid)) {
            showFriendFeedback("You are already friends with this account.");
            return;
        }
        if (incomingFriendRequests.some((request) =>
            request.fromUid === recipient.uid && request.status === "pending"
        )) {
            showFriendFeedback("This person has already sent you a request. Accept it below.");
            return;
        }
        if (outgoingFriendRequests.some((request) =>
            request.toUid === recipient.uid && request.status === "pending"
        )) {
            showFriendFeedback("You already have a pending request for this account.");
            return;
        }

        showFriendFeedback("Sending friend request...");
        await addDoc(collection(db, "friendRequests"), {
            fromUid: user.uid,
            toUid: recipient.uid,
            fromName: user.displayName || user.email,
            fromEmail: user.email,
            fromPhoto: user.photoURL || "caticon.jpg",
            toName: recipient.name || recipientEmail,
            toEmail: recipientEmail,
            toPhoto: recipient.photoURL || "caticon.jpg",
            status: "pending",
            createdAt: serverTimestamp()
        });
        friendEmailInput.value = "";
        showFriendFeedback(`Friend request sent to ${recipientEmail}.`);
        if (pendingFriendInvite === recipientEmail) {
            pendingFriendInvite = "";
            const currentUrl = new URL(window.location.href);
            currentUrl.searchParams.delete("friendInvite");
            window.history.replaceState(null, "", `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`);
        }
    } catch (error) {
        console.error("Failed to send friend request:", error);
        showFriendFeedback(`Could not send friend request: ${error.message}`, true);
    } finally {
        submitButton.disabled = false;
    }
});

//time element (clock)
function updateTime() {
    const now = new Date();
    const dateText = document.querySelector("#dateElement");
    const timeText = document.querySelector("#timeElement");

    const date = now.toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric"
    });

    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");

    dateText.textContent = date;
    timeText.textContent = `${hours}:${minutes}`;
}

setInterval(updateTime, 1000);
updateTime();

// Pomodoro countdown
const countdownTimer = document.getElementById("countdownTimer");
const button = document.getElementById("bigButton");
const resetButton = document.getElementById("resetButton");
const progressBar = document.getElementById("progressBar");
const timerStatus = document.getElementById("timerStatus");
const sessionCountText = document.getElementById("sessionCount");
const dailyFactText = document.getElementById("dailyFactText");
const dailyFactSource = document.getElementById("dailyFactSource");
const modeButtons = document.querySelectorAll(".modeButton");
const whiteNoiseAudio = document.getElementById("whiteNoiseAudio");
const brownNoiseAudio = document.getElementById("brownNoiseAudio");
const pinkNoiseAudio = document.getElementById("pinkNoiseAudio");
const rainSoundAudio = document.getElementById("rainSoundAudio");
const birdSoundAudio = document.getElementById("birdSoundAudio");
const keyboardSoundAudio = document.getElementById("keyboardSoundAudio");
const timerCompleteAudio = document.getElementById("timerCompleteAudio");
const soundButtons = document.querySelectorAll(".sound-button");
const volumeSliders = document.querySelectorAll(".volumeSlider");
const streakCount = document.getElementById("streakCount");
const bestStreakCount = document.getElementById("bestStreakCount");
const totalSessionsCount = document.getElementById("totalSessionsCount");
const todaySessionsCount = document.getElementById("todaySessionsCount");
const focusDurationInput = document.getElementById("focusDuration");
const shortBreakDurationInput = document.getElementById("shortBreakDuration");
const longBreakDurationInput = document.getElementById("longBreakDuration");
const settingsButton = document.getElementById("settingsButton");
const statsButton = document.getElementById("statsButton");
const customButton = document.getElementById("customButton");
const backgroundButtons = document.querySelectorAll(".backgroundButton");
const themeButtons = document.querySelectorAll(".themeButton");


const soundAudios = {
    white: whiteNoiseAudio,
    brown: brownNoiseAudio,
    pink: pinkNoiseAudio,
    rain: rainSoundAudio,
    birds: birdSoundAudio,
    keyboard: keyboardSoundAudio
};

const backgrounds = {
    space: "url(https://wallpapercave.com/wp/wp14437838.jpg)",
    mountains: "url(https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcQZZ_LcV-dj7hGDYk0jlYJwoLXTfd9sN-cghqX2X44dNtYU_b6J9DeNBJc&s=10)",
    lake: "url(https://4kwallpapers.com/images/wallpapers/sunset-lake-purple-pink-sky-scenery-8k-3840x2160-92.jpg)",
    cybercity: "url(https://plus.unsplash.com/premium_photo-1733259750830-4cc0bd8d3979?fm=jpg&q=60&w=3000&auto=format&fit=crop&ixlib=rb-4.1.0&ixid=M3wxMjA3fDB8MHxzZWFyY2h8NXx8cHVycGxlJTIwY2l0eXxlbnwwfHwwfHx8MA%3D%3D)",
    forest: "url(https://4kwallpapers.com/images/wallpapers/thick-forest-3840x2160-14776.jpg)",
    "misty lake": "url(https://images7.alphacoders.com/734/thumb-1920-734014.jpg)",
    aurora: "url(https://preview.redd.it/northern-lights-aurora-3840-x-2160-v0-3hftxkluni681.jpg?width=3840&format=pjpg&auto=webp&s=070a3db9ab280730e4cdc7823f91908e4d5d2ed7)"
};

const themeBackgrounds = {
    "original-purple": ["space", "lake", "cybercity"],
    "midnight-blue": ["mountains", "space"],
    sage: ["forest", "aurora", "misty lake"]
};

const defaultBackgroundByTheme = {
    "original-purple": "space",
    "midnight-blue": "mountains",
    sage: "forest"
};

function updateAvailableBackgrounds(themeName) {
    const allowedBackgrounds =
        themeBackgrounds[themeName] || themeBackgrounds["original-purple"];

    backgroundButtons.forEach((button) => {
        button.hidden = !allowedBackgrounds.includes(button.dataset.background);
    });

    // Switch to the theme's default if the current wallpaper isn't allowed.
    if (!allowedBackgrounds.includes(preferences.background)) {
        preferences.background =
            defaultBackgroundByTheme[themeName] || "space";

        applyBackgroundWithoutSaving(preferences.background);
    }
}

const backgroundStorageKey = "pomodoroBackground";
const PREFERENCES_STORAGE_KEY = "pomodoroPreferences";
const defaultPreferences = {
    theme: "original-purple",
    background: "space",
    focusDuration: 25,
    shortBreakDuration: 5,
    longBreakDuration: 15,
    volumes: { white: 0.5, brown: 0.5, pink: 0.5, rain: 0.5, birds: 0.5, keyboard: 0.5 }
};
let preferences = {
    ...defaultPreferences,
    ...readUserStoredJson(PREFERENCES_STORAGE_KEY, {
        ...defaultPreferences,
        background: readLegacyStoredValue(backgroundStorageKey, "space")
    }, null)
};
focusDurationInput.value = preferences.focusDuration;
shortBreakDurationInput.value = preferences.shortBreakDuration;
longBreakDurationInput.value = preferences.longBreakDuration;

const modes = {
    focus: { label: "Focus", seconds: focusDurationInput.value * 60, ready: "Ready to focus" },
    shortBreak: { label: "Short break", seconds: shortBreakDurationInput.value * 60, ready: "Ready for a short break" },
    longBreak: { label: "Long break", seconds: longBreakDurationInput.value * 60, ready: "Ready for a long break" }
};

let currentMode = "focus";
let totalSeconds = modes[currentMode].seconds;
let countdown = totalSeconds;
const progressStorageKey = "pomodoroProgress";
let progress = loadProgress();
let isRunning = false;
let timer = null;

// COLOR THEMES

const availableThemes = {
    "original-purple": "Original Purple",
    "midnight-blue": "Midnight Blue",
    sage: "Sage"
};

function applyThemeWithoutSaving(themeName) {
    updateAvailableBackgrounds(themeName);
    const theme = availableThemes[themeName]
        ? themeName
        : "original-purple";

    document.body.dataset.theme = theme;

    themeButtons.forEach((button) => {
        const active = button.dataset.theme === theme;

        button.classList.toggle("active", active);
        button.setAttribute("aria-pressed", String(active));
    });
}

function applyTheme(themeName) {
    const theme = availableThemes[themeName]
        ? themeName
        : "original-purple";

    preferences.theme = theme;

    applyThemeWithoutSaving(theme);
    updateAvailableBackgrounds(preferences.theme);
    savePreferences();
}

function applyBackground(backgroundName) {
    const background = backgrounds[backgroundName] ? backgroundName : "space";
    document.body.style.backgroundImage = backgrounds[background];
    backgroundButtons.forEach((backgroundButton) => {
        const isActive = backgroundButton.dataset.background === background;
        backgroundButton.classList.toggle("active", isActive);
        backgroundButton.setAttribute("aria-pressed", String(isActive));
    });
    preferences.background = background;
    savePreferences();
}

function getDateKey(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function loadProgress() {
    return normalizeProgress(readUserStoredJson(progressStorageKey, {}));
}

function normalizeProgress(savedProgress = {}) {
    savedProgress = savedProgress && typeof savedProgress === "object" ? savedProgress : {};
    return {
        totalSessions: Number(savedProgress.totalSessions) || 0,
        currentStreak: Number(savedProgress.currentStreak) || 0,
        bestStreak: Number(savedProgress.bestStreak) || 0,
        lastSessionDate: savedProgress.lastSessionDate || "",
        dailySessions: savedProgress.dailySessions && typeof savedProgress.dailySessions === "object"
            ? savedProgress.dailySessions
            : {}
    };
}

function saveProgress() {
    writeUserStoredJson(progressStorageKey, progress);
    queueUserDataSave("progress", progress);
}

function updateProgressDisplay() {
    const today = getDateKey();
    streakCount.textContent = progress.currentStreak;
    bestStreakCount.textContent = progress.bestStreak;
    totalSessionsCount.textContent = progress.totalSessions;
    todaySessionsCount.textContent = progress.dailySessions[today] || 0;
    sessionCountText.textContent = `${progress.totalSessions} focus session${progress.totalSessions === 1 ? "" : "s"} completed`;
}

function applyProgress(value) {
    progress = normalizeProgress(value);
    writeUserStoredJson(progressStorageKey, progress);
    updateProgressDisplay();
}

registerUserDataSource(
    "progress",
    progressStorageKey,
    () => progress,
    applyProgress,
    () => normalizeProgress(readLegacyStoredJson(progressStorageKey, {}))
);

function savePreferences() {
    writeUserStoredJson(PREFERENCES_STORAGE_KEY, preferences);
    localStorage.setItem(getUserStorageKey(backgroundStorageKey), preferences.background);
    queueUserDataSave("preferences", preferences);
}

function applyPreferences(value) {
    const next = { ...defaultPreferences, ...(value && typeof value === "object" ? value : {}) };
    next.volumes = { ...defaultPreferences.volumes, ...(value?.volumes || {}) };
    Object.keys(next.volumes).forEach((sound) => {
        next.volumes[sound] = Math.min(1, Math.max(0, Number(next.volumes[sound]) || 0));
    });
    next.background = backgrounds[next.background] ? next.background : "space";
    next.theme = availableThemes[next.theme] ? next.theme: "original-purple";
    next.focusDuration = Math.min(120, Math.max(1, Number(next.focusDuration) || 25));
    next.shortBreakDuration = Math.min(30, Math.max(1, Number(next.shortBreakDuration) || 5));
    next.longBreakDuration = Math.min(60, Math.max(1, Number(next.longBreakDuration) || 15));
    preferences = next;
    focusDurationInput.value = next.focusDuration;
    shortBreakDurationInput.value = next.shortBreakDuration;
    longBreakDurationInput.value = next.longBreakDuration;
    modes.focus.seconds = next.focusDuration * 60;
    modes.shortBreak.seconds = next.shortBreakDuration * 60;
    modes.longBreak.seconds = next.longBreakDuration * 60;
    volumeSliders.forEach((volumeSlider) => {
        const volume = next.volumes[volumeSlider.dataset.sound];
        volumeSlider.value = volume;
        soundAudios[volumeSlider.dataset.sound].volume = volume;
    });
    applyBackgroundWithoutSaving(next.background);
    applyThemeWithoutSaving(next.theme);
    writeUserStoredJson(PREFERENCES_STORAGE_KEY, preferences);
    if (!isRunning) {
        totalSeconds = modes[currentMode].seconds;
        countdown = totalSeconds;
        renderTimer();
    }
}

function applyBackgroundWithoutSaving(backgroundName) {
    const background = backgrounds[backgroundName] ? backgroundName : "space";
    document.body.style.backgroundImage = backgrounds[background];
    backgroundButtons.forEach((backgroundButton) => {
        const isActive = backgroundButton.dataset.background === background;
        backgroundButton.classList.toggle("active", isActive);
        backgroundButton.setAttribute("aria-pressed", String(isActive));
    });
    themeButtons.forEach((themeButton) => {
    themeButton.addEventListener("click", () => {
        applyTheme(themeButton.dataset.theme);});
    });
}

registerUserDataSource(
    "preferences",
    PREFERENCES_STORAGE_KEY,
    () => preferences,
    applyPreferences,
    () => {
        const legacyPreferences = readLegacyStoredJson(PREFERENCES_STORAGE_KEY, {});
        return {
            ...defaultPreferences,
            ...legacyPreferences,
            background: legacyPreferences.background || readLegacyStoredValue(backgroundStorageKey, "space")
        };
    }
);

function savePreferenceInputs() {
    preferences = {
        ...preferences,
        focusDuration: Number(focusDurationInput.value) || defaultPreferences.focusDuration,
        shortBreakDuration: Number(shortBreakDurationInput.value) || defaultPreferences.shortBreakDuration,
        longBreakDuration: Number(longBreakDurationInput.value) || defaultPreferences.longBreakDuration
    };
    applyPreferences(preferences);
    savePreferences();
}

[focusDurationInput, shortBreakDurationInput, longBreakDurationInput].forEach((input) => {
    input.addEventListener("change", savePreferenceInputs);
});

async function loadDailyFact() {
    try {
        const response = await fetch("https://uselessfacts.jsph.pl/api/v2/facts/today");
        if (!response.ok) {
            throw new Error(`Fact request failed with status ${response.status}`);
        }

        const fact = await response.json();
        dailyFactText.textContent = fact.text || "Today's fact could not be loaded.";

        if (fact.source_url) {
            dailyFactSource.href = fact.source_url;
            dailyFactSource.hidden = false;
        }
    } catch {
        dailyFactText.textContent = "Today's fact is unavailable right now.";
    }
}

function recordFocusSession() {
    const today = getDateKey();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = getDateKey(yesterday);

    progress.totalSessions += 1;
    progress.dailySessions[today] = (progress.dailySessions[today] || 0) + 1;
    progress.currentStreak = progress.lastSessionDate === yesterdayKey
        ? progress.currentStreak + 1
        : progress.lastSessionDate === today
            ? progress.currentStreak
            : 1;
    progress.bestStreak = Math.max(progress.bestStreak, progress.currentStreak);
    progress.lastSessionDate = today;
    saveProgress();
    updateProgressDisplay();
}

function formatCountdown(totalSecondsLeft) {
    const minutes = String(Math.floor(totalSecondsLeft / 60)).padStart(2, "0");
    const seconds = String(totalSecondsLeft % 60).padStart(2, "0");
    return `${minutes}:${seconds}`;
}

function pauseCountdown() {
    if (!isRunning) {
        return;
    }

    clearInterval(timer);
    timer = null;
    isRunning = false;
    button.textContent = "Resume";
    timerStatus.textContent = "Paused";
    syncTimerPresence();
}

function renderTimer() {
    countdownTimer.textContent = formatCountdown(countdown);
    progressBar.style.width = `${(countdown / totalSeconds) * 100}%`;
    document.title = `${formatCountdown(countdown)} - ${modes[currentMode].label}`;
}

function selectMode(modeName) {
    if (isRunning || !modes[modeName]) {
        return;
    }

    currentMode = modeName;
    totalSeconds = modes[currentMode].seconds;
    countdown = totalSeconds;
    modeButtons.forEach((modeButton) => {
        const isActive = modeButton.dataset.mode === currentMode;
        modeButton.classList.toggle("active", isActive);
        modeButton.setAttribute("aria-pressed", String(isActive));
    });
    button.textContent = "Start";
    timerStatus.textContent = modes[currentMode].ready;
    renderTimer();
}

function finishCountdown() {
    clearInterval(timer);
    timer = null;
    isRunning = false;
    syncTimerPresence();

    timerCompleteAudio.currentTime = 0;
    timerCompleteAudio.play().catch(() => {});

    if (currentMode === "focus") {
        recordFocusSession();
    }

    const nextMode = currentMode === "focus"
        ? progress.totalSessions % 4 === 0 ? "longBreak" : "shortBreak"
        : "focus";
    currentMode = nextMode;
    totalSeconds = modes[currentMode].seconds;
    countdown = totalSeconds;
    modeButtons.forEach((modeButton) => {
        const isActive = modeButton.dataset.mode === currentMode;
        modeButton.classList.toggle("active", isActive);
        modeButton.setAttribute("aria-pressed", String(isActive));
    });
    button.textContent = "Start";
    timerStatus.textContent = `${modes[currentMode].label} ready`;
    renderTimer();
}

function startCountdown() {
    if (isRunning) {
        pauseCountdown();
        return;
    }

    if (countdown === 0) {
        countdown = totalSeconds;
        renderTimer();
    }

    isRunning = true;
    button.textContent = "Pause";
    timerStatus.textContent = `${modes[currentMode].label} in progress`;
    syncTimerPresence();

    timer = setInterval(() => {
        if (countdown > 0) {
            countdown -= 1;
            renderTimer();
        } else {
            finishCountdown();
        }
    }, 1000);
}

function resetCountdown() {
    clearInterval(timer);
    timer = null;
    isRunning = false;
    syncTimerPresence();
    countdown = totalSeconds;
    button.textContent = "Start";
    timerStatus.textContent = modes[currentMode].ready;
    renderTimer();
}

function syncTimerPresence() {
    const user = window.currentUser;
    if (!user || !userProfileReady) return;
    const presence = isRunning ? "focusing" : manualPresence;
    renderOwnStatus(friendStatusMessageInput.value.trim(), presence);
    setDoc(doc(db, "users", user.uid), { manualPresence, presence }, { merge: true })
        .catch((error) => {
            console.error("Could not update your timer presence:", error);
            friendStatusFeedback.textContent = `Could not update presence: ${error.message}`;
        });
}

modeButtons.forEach((modeButton) => {
    modeButton.setAttribute("aria-pressed", String(modeButton.classList.contains("active")));
    modeButton.addEventListener("click", () => selectMode(modeButton.dataset.mode));
});

renderTimer();
updateProgressDisplay();
loadDailyFact();
button.addEventListener("click", startCountdown);
resetButton.addEventListener("click", resetCountdown);

function setupExpandablePanel(buttonElement, panelClass) {
    const panel = buttonElement.parentElement.querySelector(`.${panelClass}`);
    const closeButton = panel.querySelector(".windowCloseButton");
    panel.hidden = true;

    buttonElement.addEventListener("click", () => {
        const isExpanded = buttonElement.getAttribute("aria-expanded") === "true";
        buttonElement.setAttribute("aria-expanded", String(!isExpanded));
        panel.hidden = isExpanded;
    });

    closeButton.addEventListener("click", () => {
        buttonElement.setAttribute("aria-expanded", "false");
        panel.hidden = true;
    });
}

setupExpandablePanel(settingsButton, "settingsMenu");
setupExpandablePanel(statsButton, "statsMenu");
setupExpandablePanel(customButton, "customMenu");

document.querySelector(".soundControls").querySelector(".windowCloseButton").addEventListener("click", () => {
    document.querySelector(".soundControls").open = false;
});

backgroundButtons.forEach((backgroundButton) => {
    backgroundButton.addEventListener("click", () => {
        applyBackground(backgroundButton.dataset.background);
    });
});

applyBackgroundWithoutSaving(preferences.background);
applyThemeWithoutSaving(preferences.theme);

soundButtons.forEach((soundButton) => {
    soundButton.addEventListener("click", async () => {
        const audio = soundAudios[soundButton.dataset.sound];

        if (audio.paused) {
            try {
                await audio.play();
                soundButton.textContent = "Pause";
                soundButton.setAttribute("aria-pressed", "true");
            } catch {
                soundButton.textContent = "Play";
            }
            return;
        }

        audio.pause();
        soundButton.textContent = "Play";
        soundButton.setAttribute("aria-pressed", "false");
    });
});

volumeSliders.forEach((volumeSlider) => {
    const audio = soundAudios[volumeSlider.dataset.sound];
    const savedVolume = preferences.volumes[volumeSlider.dataset.sound];
    volumeSlider.value = savedVolume;
    audio.volume = savedVolume;

    volumeSlider.addEventListener("input", () => {
        audio.volume = Number(volumeSlider.value);
        preferences.volumes[volumeSlider.dataset.sound] = audio.volume;
        savePreferences();
    });
});

const blockList = document.getElementById('block-list');
const dailyTotalEl = document.getElementById('daily-study-total');
const notifBtn = document.getElementById('notif-btn');
const notifDropdown = document.getElementById('notif-dropdown');
const notifDot = document.getElementById('notif-dot');

const STORAGE_KEY = 'pomodoro_todo_state_v2';
let totalSecondsToday = 0;
let lastSavedDate = new Date().toDateString();
let stopwatchInterval = null;
let profileSyncFailed = false;

// Format seconds into "1h 24m" (or shows seconds when actively ticking)
function formatStudyTime(seconds, showSeconds = false) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (showSeconds) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

function updateStudyDisplay(isRunning = false) {
  dailyTotalEl.textContent = formatStudyTime(totalSecondsToday, isRunning);
}

// Check if midnight (12:00 AM) has passed -> reset daily seconds & delete completed tasks
function checkMidnightReset(blocks) {
  const todayStr = new Date().toDateString();
  if (lastSavedDate !== todayStr) {
    lastSavedDate = todayStr;
    totalSecondsToday = 0;
    // Keep headings and uncompleted tasks; remove completed tasks
    return blocks.filter((b) => b.isHeading || !b.completed);
  }
  return blocks;
}

function saveState(syncRemote = true) {
  const blocks = Array.from(blockList.children).map((row) => ({
    text: row.querySelector('.block-input').value,
    isHeading: row.classList.contains('is-heading'),
    completed: row.classList.contains('completed'),
    isPrivate: row.classList.contains('is-private'),
    isActive: Boolean(row.querySelector('.active-toggle input')?.checked)
  }));

  const taskData = { date: lastSavedDate, totalSecondsToday, blocks };
  writeUserStoredJson(STORAGE_KEY, taskData);
  if (syncRemote) {
    queueUserDataSave("tasks", {
      ...taskData,
      blocks: blocks.map((block) => ({ ...block, isActive: false }))
    });
  }

  if (syncRemote && window.currentUser && userProfileReady && typeof db !== "undefined") {
    const publicTasks = blocks
      .filter((b) => !b.isPrivate && !b.isHeading && b.text.trim() !== "")
      .map((b) => ({ text: b.text, completed: b.completed }));

    setDoc(doc(db, "users", window.currentUser.uid), {
      todaySeconds: totalSecondsToday,
      todayDate: lastSavedDate,
      totalSessions: progress?.totalSessions || 0,
      publicTasks
    }, { merge: true }).then(() => {
      profileSyncFailed = false;
    }).catch((error) => {
      if (!profileSyncFailed) {
        profileSyncFailed = true;
        console.error("Could not sync study progress:", error);
        showFriendFeedback(`Could not sync study progress: ${error.message}`, true);
      }
    });
  }
}

// Start or stop the live stopwatch based on whether any task toggle is ON
function syncStopwatch() {
  const anyActive = Boolean(blockList.querySelector('.active-toggle input:checked'));

  if (anyActive && !stopwatchInterval) {
    updateStudyDisplay(true);
    stopwatchInterval = setInterval(() => {
      // Handle crossing 12:00 AM while actively studying
      const todayStr = new Date().toDateString();
      if (lastSavedDate !== todayStr) {
        lastSavedDate = todayStr;
        totalSecondsToday = 0;
        Array.from(blockList.querySelectorAll('.block-row.completed')).forEach((r) => r.remove());
      }
      totalSecondsToday += 1;
      updateStudyDisplay(true);
      saveState(totalSecondsToday % 30 === 0);
    }, 1000);
  } else if (!anyActive && stopwatchInterval) {
    clearInterval(stopwatchInterval);
    stopwatchInterval = null;
    updateStudyDisplay(false);
    saveState();
  }
}

// Toggle notifications dropdown
notifBtn.addEventListener('click', () => {
  notifDropdown.hidden = !notifDropdown.hidden;
  if (!notifDropdown.hidden) notifDot.hidden = true;
});

function createBlock({ text = '', isHeading = false, isPrivate = false, isActive = false, completed = false } = {}) {
  const row = document.createElement('div');
  row.className = 'block-row';
  if (isHeading) row.classList.add('is-heading');
  if (completed) row.classList.add('completed');
  if (isPrivate) row.classList.add('is-private');
  if (isActive) row.classList.add('is-active');

  if (!isHeading) {
    const checkbox = document.createElement('button');
    checkbox.type = 'button';
    checkbox.className = 'checkbox';
    checkbox.addEventListener('click', () => {
      row.classList.toggle('completed');
      if (row.classList.contains('completed')) {
        row.classList.remove('is-active');
        const toggle = row.querySelector('.active-toggle input');
        if (toggle) toggle.checked = false;
        syncStopwatch();
      }
      saveState();
    });
    row.appendChild(checkbox);
  }

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'block-input';
  input.value = text;
  input.placeholder = isHeading ? 'Heading...' : "Today's to-do's...";
  input.addEventListener('input', saveState);
  row.appendChild(input);

  if (!isHeading) {
    const eyeBtn = document.createElement('button');
    eyeBtn.type = 'button';
    eyeBtn.className = 'privacy-eye-btn';
    const eyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    const privateEyeSvg = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.58 10.58a2 2 0 0 0 2.83 2.83"></path><path d="M16.68 16.68A10.94 10.94 0 0 1 12 17.5c-5.5 0-9-5.5-9-5.5a15.6 15.6 0 0 1 4.1-4.9"></path><path d="M9.88 5.2A10.8 10.8 0 0 1 12 5c5.5 0 9 7 9 7a15.6 15.6 0 0 1-2.1 3"></path><path d="m3 3 18 18"></path></svg>';
    const updateEyeIcon = () => {
      eyeBtn.innerHTML = row.classList.contains('is-private') ? privateEyeSvg : eyeSvg;
    };
    updateEyeIcon();
    eyeBtn.addEventListener('click', () => {
      row.classList.toggle('is-private');
      updateEyeIcon();
      saveState();
    });

    const label = document.createElement('label');
    label.className = 'active-toggle';
    const toggleInput = document.createElement('input');
    toggleInput.type = 'checkbox';
    toggleInput.checked = isActive;

    const track = document.createElement('span');
    track.className = 'toggle-track';
    const thumb = document.createElement('span');
    thumb.className = 'toggle-thumb';
    track.appendChild(thumb);

    toggleInput.addEventListener('change', () => {
      // Turn off other active tasks so only one stopwatch task runs at a time
      if (toggleInput.checked) {
        blockList.querySelectorAll('.block-row').forEach((otherRow) => {
          if (otherRow !== row) {
            otherRow.classList.remove('is-active');
            const otherToggle = otherRow.querySelector('.active-toggle input');
            if (otherToggle) otherToggle.checked = false;
          }
        });
      }
      row.classList.toggle('is-active', toggleInput.checked);
      syncStopwatch();
      saveState();
    });

    label.append(toggleInput, track);
    row.append(eyeBtn, label);
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const newBlock = createBlock({ isHeading: false });
      row.after(newBlock);
      newBlock.querySelector('.block-input').focus();
      saveState();
    }
    if (e.key === 'Backspace' && input.selectionStart === 0 && input.selectionEnd === 0) {
      e.preventDefault();
      if (!row.classList.contains('is-heading')) {
        const headingBlock = createBlock({ text: input.value, isHeading: true });
        row.replaceWith(headingBlock);
        headingBlock.querySelector('.block-input').focus();
        syncStopwatch();
        saveState();
      } else if (input.value === '' && blockList.children.length > 1) {
        const prevRow = row.previousElementSibling;
        row.remove();
        if (prevRow) prevRow.querySelector('.block-input').focus();
        saveState();
      }
    }
  });

  return row;
}

function loadState() {
  const parsed = readUserStoredJson(STORAGE_KEY, null);
  if (parsed) {
    try {
      lastSavedDate = parsed.date || new Date().toDateString();
      totalSecondsToday = parsed.totalSecondsToday || 0;
      const validBlocks = checkMidnightReset(parsed.blocks || []);

      if (validBlocks.length > 0) {
        validBlocks.forEach((b) => blockList.appendChild(createBlock(b)));
        updateStudyDisplay(false);
        syncStopwatch();
        saveState();
        return;
      }
    } catch (e) {
      console.error(e);
    }
  }
  blockList.appendChild(createBlock());
  updateStudyDisplay(false);
}

loadState();

function applyTaskData(value) {
  const previousDate = lastSavedDate;
  const previousTotalSecondsToday = totalSecondsToday;
  const activeInput = blockList.querySelector('.active-toggle input:checked');
  const activeRow = activeInput?.closest('.block-row');
  const activeTaskIndex = activeRow ? Array.from(blockList.children).indexOf(activeRow) : -1;
  const activeTaskText = activeRow?.querySelector('.block-input')?.value;
  const preserveActiveTask = Boolean(
    activeUserDataUid &&
    window.currentUser?.uid === activeUserDataUid &&
    stopwatchInterval &&
    activeTaskIndex >= 0
  );
  const taskData = value && typeof value === "object" ? value : {};
  lastSavedDate = taskData.date || new Date().toDateString();
  totalSecondsToday = Number(taskData.totalSecondsToday) || 0;
  const blocks = checkMidnightReset(Array.isArray(taskData.blocks) ? taskData.blocks : []);
  const renderedBlocks = blocks.length ? blocks : [{}];

  if (preserveActiveTask) {
    let activeIndex = renderedBlocks.findIndex((block, index) =>
      index === activeTaskIndex &&
      !block.isHeading &&
      !block.completed &&
      String(block.text || "") === activeTaskText
    );
    if (activeIndex < 0) {
      activeIndex = renderedBlocks.findIndex((block) =>
        !block.isHeading &&
        !block.completed &&
        String(block.text || "") === activeTaskText
      );
    }
    if (activeIndex >= 0) renderedBlocks[activeIndex] = { ...renderedBlocks[activeIndex], isActive: true };
    if (lastSavedDate === previousDate) {
      totalSecondsToday = Math.max(previousTotalSecondsToday, totalSecondsToday);
    }
  }

  if (stopwatchInterval) {
    clearInterval(stopwatchInterval);
    stopwatchInterval = null;
  }
  blockList.replaceChildren();
  renderedBlocks.forEach((block) => blockList.appendChild(createBlock(block)));
  writeUserStoredJson(STORAGE_KEY, { date: lastSavedDate, totalSecondsToday, blocks: renderedBlocks });
  updateStudyDisplay(false);
  syncStopwatch();
}

registerUserDataSource(
  "tasks",
  STORAGE_KEY,
  () => ({
    date: lastSavedDate,
    totalSecondsToday,
    blocks: Array.from(blockList.children).map((row) => ({
      text: row.querySelector('.block-input').value,
      isHeading: row.classList.contains('is-heading'),
      completed: row.classList.contains('completed'),
      isPrivate: row.classList.contains('is-private'),
      isActive: false
    }))
  }),
  applyTaskData,
  () => readLegacyStoredJson(STORAGE_KEY, {
    date: new Date().toDateString(),
    totalSecondsToday: 0,
    blocks: [{ text: '', isHeading: false, completed: false, isPrivate: false, isActive: false }]
  })
);

// --- CAROUSEL SWIPE & TAB TOGGLE ---
const carouselViewport = document.getElementById('carouselViewport');
const carouselTabs = document.querySelectorAll('.carouselTab');

function goToCarouselSlide(slideIndex) {
    const targetIndex = Math.max(0, Math.min(carouselTabs.length - 1, slideIndex));
    carouselViewport.scrollTo({
        left: targetIndex * carouselViewport.clientWidth,
        behavior: 'smooth'
    });
}

carouselTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
        goToCarouselSlide(Number(tab.dataset.slide));
    });
});

let touchStart = null;

carouselViewport.addEventListener('touchstart', (event) => {
    if (event.touches.length !== 1) {
        touchStart = null;
        return;
    }

    touchStart = {
        x: event.touches[0].clientX,
        y: event.touches[0].clientY
    };
}, { passive: true });

carouselViewport.addEventListener('touchend', (event) => {
    if (!touchStart) return;

    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - touchStart.x;
    const deltaY = touch.clientY - touchStart.y;
    touchStart = null;

    if (Math.abs(deltaX) < 50 || Math.abs(deltaX) <= Math.abs(deltaY)) return;

    const activeIndex = Math.round(carouselViewport.scrollLeft / carouselViewport.clientWidth);
    goToCarouselSlide(activeIndex + (deltaX < 0 ? 1 : -1));
}, { passive: true });

carouselViewport.addEventListener('touchcancel', () => {
    touchStart = null;
}, { passive: true });

// Sync active tab with the visible slide
carouselViewport.addEventListener('scroll', () => {
    const activeIndex = Math.round(carouselViewport.scrollLeft / carouselViewport.clientWidth);
    carouselTabs.forEach((tab, idx) => {
        tab.classList.toggle('active', idx === activeIndex);
    });
});

// --- COURSE & SELF-STUDY GRADE TRACKER ---
const COURSES_STORAGE_KEY = 'pomodoro_courses_v1';
const openAddCourseBtn = document.getElementById('openAddCourseBtn');
const addCourseForm = document.getElementById('addCourseForm');
const courseNameInput = document.getElementById('courseNameInput');
const isSelfStudyInput = document.getElementById('isSelfStudyInput');
const coursesContainer = document.getElementById('coursesContainer');

const defaultCourses = [
    {
        id: 1,
        name: '[sample course]',
        isSelfStudy: false,
        items: [
            { id: 101, title: 'Calculus Quiz 1', weight: 15, grade: 92, status: 'Completed', dueDate: '' },
            { id: 102, title: 'Vectors Test', weight: 25, grade: null, status: 'Upcoming', dueDate: '2026-12-22' }
        ]
    }
];
const cloneDefaultCourses = () => JSON.parse(JSON.stringify(defaultCourses));
let courses = readUserStoredJson(COURSES_STORAGE_KEY, null) || cloneDefaultCourses();

function saveCourses() {
    writeUserStoredJson(COURSES_STORAGE_KEY, courses);
    queueUserDataSave("courses", courses);
}

function calculateCourseStats(course) {
    if (course.isSelfStudy) {
        // For self-study: progress is based on completed modules/weights
        const totalWeight = course.items.reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
        const doneWeight = course.items
            .filter((item) => item.status === 'Completed')
            .reduce((sum, item) => sum + (Number(item.weight) || 1), 0);
        const pct = totalWeight > 0 ? Math.round((doneWeight / totalWeight) * 100) : 0;
        return { label: `${pct}% Done`, progress: pct };
    } else {
        // For graded courses: weighted average of completed graded items
        let earned = 0;
        let gradedWeight = 0;
        course.items.forEach((item) => {
            if (item.status === 'Completed' && item.grade !== null && item.grade !== '') {
                const w = Number(item.weight) || 0;
                earned += Number(item.grade) * w;
                gradedWeight += w;
            }
        });
        const avg = gradedWeight > 0 ? (earned / gradedWeight).toFixed(1) : '--';
        const progressVal = gradedWeight > 0 ? Math.min(100, Math.round(Number(avg))) : 0;
        return { label: avg === '--' ? 'No grades' : `${avg}% Avg`, progress: progressVal };
    }
}

function renderCourses() {
    coursesContainer.innerHTML = '';

    courses.forEach((course) => {
        const stats = calculateCourseStats(course);
        const block = document.createElement('div');
        block.className = 'courseBlock';

        block.innerHTML = `
            <div class="courseTopBar">
                <h3 class="courseTitle">${course.name}</h3>
                ${course.isSelfStudy ? '<span class="selfStudyTag">Self-Study</span>' : ''}
                <span class="courseAvgBadge">${stats.label}</span>
                <div class="courseMiniTrack" title="${stats.progress}%">
                    <div class="courseMiniFill" style="width: ${stats.progress}%"></div>
                </div>
                <button type="button" class="deleteCourseBtn" title="Delete course">&times;</button>
            </div>
            <table class="gradeTable">
                <thead>
                    <tr>
                        <th>${course.isSelfStudy ? 'Topic / Unit' : 'Assignment'}</th>
                        <th>${course.isSelfStudy ? 'Est. %' : 'Weight'}</th>
                        <th>Status</th>
                        <th>${course.isSelfStudy ? 'Target / Notes' : 'Grade / Due'}</th>
                    </tr>
                </thead>
                <tbody></tbody>
            </table>
            <button type="button" class="addItemRowBtn">+ Add ${course.isSelfStudy ? 'Unit / Task' : 'Assignment'}</button>
        `;

        // Delete Course
        block.querySelector('.deleteCourseBtn').addEventListener('click', () => {
            courses = courses.filter((c) => c.id !== course.id);
            saveCourses();
            renderCourses();
        });

        // Populate Table Rows
        const tbody = block.querySelector('tbody');
        course.items.forEach((item) => {
            const tr = document.createElement('tr');
            const isDone = item.status === 'Completed';
            const statusClass = item.status === 'Learned' ? 'learned' : (isDone ? 'done' : 'todo');
            const statusLabel = course.isSelfStudy
                ? (isDone ? 'Mastered' : (item.status === 'Learned' ? 'Learned' : 'Pending'))
                : (isDone ? 'Completed' : 'Upcoming');

            let detailText = '';
            if (course.isSelfStudy) {
                detailText = isDone
                    ? 'Mastered ✓'
                    : (item.status === 'Learned'
                        ? 'Needs more practice'
                        : (item.dueDate ? `Goal: ${item.dueDate}` : 'In progress'));
            } else {
                detailText = isDone
                    ? (item.grade !== null && item.grade !== '' ? `<strong>${item.grade}%</strong>` : 'Graded')
                    : (item.dueDate ? `Due: ${item.dueDate}` : 'Pending');
            }

            tr.innerHTML = `
                <td>${item.title}</td>
                <td>${item.weight}%</td>
                <td>
                    <button
                        type="button"
                        class="statusPill ${statusClass}"
                        title="${course.isSelfStudy && item.status === 'Learned' ? 'Learned but not mastered yet' : ''}">
                        ${statusLabel}
                    </button>
                </td>
                <td>${detailText}</td>
            `;

            // Self-study cycles through pending, learned, and mastered; graded courses keep their existing toggle.
            tr.querySelector('.statusPill').addEventListener('click', () => {
                if (course.isSelfStudy) {
                    const selfStudyStatuses = ['Upcoming', 'Learned', 'Completed'];
                    const currentStatusIndex = selfStudyStatuses.indexOf(item.status);
                    item.status = selfStudyStatuses[(currentStatusIndex + 1) % selfStudyStatuses.length];
                } else if (!isDone) {
                    item.status = 'Completed';
                    const entered = prompt(`Enter grade (%) for "${item.title}" (leave blank if ungraded):`, item.grade ?? '');
                    if (entered !== null && entered.trim() !== '' && !isNaN(entered)) {
                        item.grade = Number(entered);
                    }
                } else {
                    item.status = 'Upcoming';
                }
                saveCourses();
                renderCourses();
            });

            tbody.appendChild(tr);
        });

        // Inline Add Item Form
        const addBtn = block.querySelector('.addItemRowBtn');
        addBtn.addEventListener('click', () => {
            if (block.querySelector('.itemInlineForm')) return;
            const form = document.createElement('form');
            form.className = 'inlineForm itemInlineForm';
            form.style.marginTop = '0.4rem';
            form.innerHTML = `
                <input type="text" name="title" placeholder="${course.isSelfStudy ? 'Unit / Chapter' : 'Assignment name'}" required>
                <input type="number" name="weight" placeholder="Weight %" min="0" max="100" value="10" style="width: 65px;" required>
                ${!course.isSelfStudy ? '<input type="number" name="grade" placeholder="Grade % (opt)" min="0" max="100" style="width: 85px;">' : ''}
                <input type="date" name="dueDate" title="Due / Target Date">
                <button type="submit" class="miniPurpleBtn">Save</button>
            `;

            form.addEventListener('submit', (e) => {
                e.preventDefault();
                const title = form.title.value.trim();
                const weight = Number(form.weight.value) || 0;
                const gradeVal = form.grade ? form.grade.value.trim() : '';
                const dueDate = form.dueDate.value;
                const hasGrade = gradeVal !== '' && !isNaN(gradeVal);

                course.items.push({
                    id: Date.now(),
                    title,
                    weight,
                    grade: hasGrade ? Number(gradeVal) : null,
                    status: hasGrade ? 'Completed' : 'Upcoming',
                    dueDate
                });

                saveCourses();
                renderCourses();
            });

            block.appendChild(form);
            form.title.focus();
        });

        coursesContainer.appendChild(block);
    });
}

openAddCourseBtn.addEventListener('click', () => {
    addCourseForm.hidden = !addCourseForm.hidden;
    if (!addCourseForm.hidden) courseNameInput.focus();
});

addCourseForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = courseNameInput.value.trim();
    if (!name) return;

    courses.push({
        id: Date.now(),
        name,
        isSelfStudy: isSelfStudyInput.checked,
        items: []
    });

    courseNameInput.value = '';
    isSelfStudyInput.checked = false;
    addCourseForm.hidden = true;
    saveCourses();
    renderCourses();
});

renderCourses();

registerUserDataSource(
    "courses",
    COURSES_STORAGE_KEY,
    () => courses,
    (value) => {
        courses = Array.isArray(value) ? value : [];
        writeUserStoredJson(COURSES_STORAGE_KEY, courses);
        renderCourses();
    },
    () => {
        const legacyCourses = readLegacyStoredJson(COURSES_STORAGE_KEY, null);
        return Array.isArray(legacyCourses) ? legacyCourses : cloneDefaultCourses();
    }
);

// --- STUDY TIMELAPSE COLLECTION (IndexedDB for real video storage) ---
const timelapseMethodSelect = document.getElementById('timelapseMethodSelect');
const phoneLinkBox = document.getElementById('phoneLinkBox');
const phoneSyncUrl = document.getElementById('phoneSyncUrl');
const copyPhoneUrlBtn = document.getElementById('copyPhoneUrlBtn');
const pairingCodeDisplay = document.getElementById('pairingCodeDisplay');

const toggleUploadBtn = document.getElementById('toggleUploadBtn');
const timelapseRecordingPanel = document.getElementById('timelapseRecordingPanel');
const timelapseRecordingPreview = document.getElementById('timelapseRecordingPreview');
const timelapseRecordingTitle = document.getElementById('timelapseRecordingTitle');
const startTimelapseRecordingBtn = document.getElementById('startTimelapseRecordingBtn');
const stopTimelapseRecordingBtn = document.getElementById('stopTimelapseRecordingBtn');
const timelapseRecordingStatus = document.getElementById('timelapseRecordingStatus');
const uploadTimelapseForm = document.getElementById('uploadTimelapseForm');
const tlTitleInput = document.getElementById('tlTitleInput');
const tlMinutesInput = document.getElementById('tlMinutesInput');
const tlVideoInput = document.getElementById('tlVideoInput');
const timelapseGallery = document.getElementById('timelapseGallery');
const totalLapsedDisplay = document.getElementById('totalLapsedDisplay');
const timelapseUploadStatus = document.getElementById('timelapseUploadStatus');
let activeRecordingStream = null;
let activeMediaRecorder = null;
let recordingChunks = [];
let recordingStartedAt = 0;
let cloudTimelapses = [];
let cloudTimelapsesUid = null;
let cloudTimelapsesReady = false;
let unsubscribeTimelapses = null;
let timelapseRenderGeneration = 0;
let timelapseMigrationUid = null;
let localTimelapseUrls = [];
const cloudTimelapseUrls = new Map();

// Generate or load persistent 4-digit pairing code for phone link
let pairCode = localStorage.getItem('pomodoro_pair_code');
if (!pairCode) {
    pairCode = Math.floor(1000 + Math.random() * 9000);
    localStorage.setItem('pomodoro_pair_code', pairCode);
}
pairingCodeDisplay.textContent = `CODE: #${pairCode}`;
const baseUrl = window.location.href.split('?')[0];
phoneSyncUrl.value = `${baseUrl}?pair=${pairCode}&mode=timelapse`;

timelapseMethodSelect.addEventListener('change', () => {
    const method = timelapseMethodSelect.value;
    phoneLinkBox.hidden = method !== 'phone';
    timelapseRecordingPanel.hidden = method !== 'screen' && method !== 'webcam';

    if (method) uploadTimelapseForm.hidden = true;
    if (timelapseRecordingPanel.hidden === false) {
        timelapseRecordingStatus.textContent = method === 'screen'
            ? 'Start recording, then choose a screen or window to share.'
            : 'Start recording to allow access to your webcam.';
    }
});

toggleUploadBtn.addEventListener('click', () => {
    uploadTimelapseForm.hidden = !uploadTimelapseForm.hidden;
    if (!uploadTimelapseForm.hidden) {
        timelapseMethodSelect.value = '';
        phoneLinkBox.hidden = true;
        timelapseRecordingPanel.hidden = true;
    }
});

startTimelapseRecordingBtn.addEventListener('click', startTimelapseRecording);
stopTimelapseRecordingBtn.addEventListener('click', () => stopTimelapseRecording());

copyPhoneUrlBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(phoneSyncUrl.value).then(() => {
        copyPhoneUrlBtn.textContent = 'Copied!';
        setTimeout(() => { copyPhoneUrlBtn.textContent = 'Copy'; }, 1800);
    });
});

// IndexedDB setup for storing video blobs locally
const DB_NAME = 'PomodoroTimelapseDB';
const STORE_NAME = 'clips';

function openTimelapseDB() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = (e) => {
            const db = e.target.result;
            if (!db.objectStoreNames.contains(STORE_NAME)) {
                db.createObjectStore(STORE_NAME, { keyPath: 'id' });
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function getAllClips() {
    const db = await openTimelapseDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

async function saveClipToDB(clip) {
    const db = await openTimelapseDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(clip);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function deleteClipFromDB(id) {
    const db = await openTimelapseDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

function getTimelapseSaveError(stage, error) {
    const code = error?.code || 'unknown';
    const detail = error?.message || String(error);
    if (code === 'storage/unknown') {
        const status = error?.status || error?.status_ || 0;
        const serverResponse = error?.serverResponse || error?.customData?.serverResponse;
        console.error('Firebase Storage returned storage/unknown during timelapse save:', error);
        if (status === 404) {
            return `Firebase Storage returned HTTP 404 for the configured bucket (${firebaseConfig.storageBucket}). Check Firebase Console > Storage > Files and set storageBucket to the exact bucket name shown there.`;
        }
        const diagnostic = serverResponse
            ? `Firebase server response: ${serverResponse}`
            : 'No server response was exposed; inspect the failed Firebase request in the browser Network panel.';
        return `${stage} failed (${code}${status ? `, HTTP ${status}` : ''}). ${diagnostic} ${detail}`;
    }
    if (code === 'storage/unauthorized') {
        return `Firebase Storage rejected the video upload (${code}). Check that storage.rules is published to this Firebase project and allows the signed-in user to write to their own timelapse folder.`;
    }
    if (code === 'permission-denied' && stage === 'Firestore metadata save') {
        return `Firestore rejected the timelapse details (${code}). Check that firestore.rules is published to this Firebase project and allows the signed-in user to write their own timelapse metadata.`;
    }
    return `${stage} failed (${code}): ${detail}`;
}

async function saveTimelapseClip(clip, onProgress) {
    const user = window.currentUser;
    if (!user) {
        await saveClipToDB(clip);
        return;
    }

    if (cloudTimelapsesUid !== user.uid || !cloudTimelapsesReady) {
        throw new Error('Your Google timelapse library is still loading. Please try again shortly.');
    }

    const path = `users/${user.uid}/timelapses/${clip.id}`;
    const fileRef = storageRef(storage, path);
    const contentType = clip.videoBlob.type || 'video/webm';
    const uploadTask = uploadBytesResumable(fileRef, clip.videoBlob, { contentType });
    try {
        await new Promise((resolve, reject) => {
            uploadTask.on('state_changed', (snapshot) => {
                const percent = snapshot.totalBytes
                    ? Math.floor((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
                    : 100;
                const transferredMb = (snapshot.bytesTransferred / (1024 * 1024)).toFixed(1);
                const totalMb = (snapshot.totalBytes / (1024 * 1024)).toFixed(1);
                onProgress?.(`Uploading to Firebase Storage: ${percent}% (${transferredMb} of ${totalMb} MB)`);
            }, reject, resolve);
        });
    } catch (error) {
        throw new Error(getTimelapseSaveError('Firebase Storage upload', error));
    }

    try {
        onProgress?.('Saving timelapse details to Firestore...');
        await setDoc(doc(db, 'users', user.uid, 'timelapses', String(clip.id)), {
            id: clip.id,
            title: clip.title,
            minutes: clip.minutes,
            date: clip.date,
            storagePath: path,
            contentType
        });
    } catch (error) {
        try {
            await deleteObject(fileRef);
        } catch (cleanupError) {
            console.error('Could not remove the incomplete timelapse upload:', cleanupError);
        }
        throw new Error(getTimelapseSaveError('Firestore metadata save', error));
    }
}

async function deleteTimelapseClip(clip) {
    const user = window.currentUser;
    if (!user) {
        await deleteClipFromDB(clip.id);
        return;
    }

    if (!clip.storagePath) {
        throw new Error('This timelapse is missing its cloud file reference.');
    }

    try {
        await deleteObject(storageRef(storage, clip.storagePath));
    } catch (error) {
        if (error.code !== 'storage/object-not-found') throw error;
    }
    await deleteDoc(doc(db, 'users', user.uid, 'timelapses', String(clip.id)));
    const cachedUrl = cloudTimelapseUrls.get(clip.storagePath);
    if (cachedUrl) URL.revokeObjectURL(cachedUrl);
    cloudTimelapseUrls.delete(clip.storagePath);
}

async function migrateGuestTimelapses(user) {
    if (timelapseMigrationUid === user.uid) return;
    timelapseMigrationUid = user.uid;
    const markerKey = getUserStorageKey('pomodoroTimelapsesMigrated', user.uid);
    const migrationState = localStorage.getItem(markerKey);

    if (migrationState === 'done') return;
    if (cloudTimelapses.length > 0 && migrationState !== 'pending') {
        localStorage.setItem(markerKey, 'done');
        return;
    }

    localStorage.setItem(markerKey, 'pending');
    try {
        const existingIds = new Set(cloudTimelapses.map((clip) => String(clip.id)));
        const localClips = await getAllClips();
        for (const clip of localClips) {
            if (!existingIds.has(String(clip.id))) {
                await saveTimelapseClip(clip);
            }
        }
        localStorage.setItem(markerKey, 'done');
    } catch (error) {
        timelapseMigrationUid = null;
        timelapseUploadStatus.textContent = `Could not move this device's timelapses to your Google account: ${error.message}`;
        reportUserDataError('Could not migrate timelapse videos:', error);
    }
}

function setActiveTimelapseUser(user) {
    if (unsubscribeTimelapses) {
        unsubscribeTimelapses();
        unsubscribeTimelapses = null;
    }
    cloudTimelapses = [];
    cloudTimelapsesUid = user?.uid || null;
    cloudTimelapsesReady = false;
    timelapseMigrationUid = null;
    cloudTimelapseUrls.forEach((url) => URL.revokeObjectURL(url));
    cloudTimelapseUrls.clear();
    timelapseUploadStatus.textContent = '';

    if (!user) {
        renderTimelapseCollection();

        return;
    }

    renderTimelapseCollection();
    unsubscribeTimelapses = onSnapshot(
        collection(db, 'users', user.uid, 'timelapses'),
        (snapshot) => {
            if (window.currentUser?.uid !== user.uid || cloudTimelapsesUid !== user.uid) return;
            cloudTimelapses = snapshot.docs.map((clipDoc) => ({ ...clipDoc.data(), id: clipDoc.id }));
            cloudTimelapsesReady = true;
            renderTimelapseCollection();
            migrateGuestTimelapses(user);
        },
        (error) => reportUserDataError('Could not load timelapses from your Google account:', error)
    );
}

function formatTotalLapsed(totalMins) {
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
}

async function renderTimelapseCollection() {
    const generation = ++timelapseRenderGeneration;
    const user = window.currentUser;
    if (user && (cloudTimelapsesUid !== user.uid || !cloudTimelapsesReady)) {
        timelapseGallery.innerHTML = '<div class="timelapseEmpty">Loading timelapses from your Google account...</div>';
        return;
    }

    const clips = user ? [...cloudTimelapses] : await getAllClips();
    clips.sort((a, b) => Number(b.id) - Number(a.id));

    const totalMinutes = clips.reduce((sum, c) => sum + (Number(c.minutes) || 0), 0);
    totalLapsedDisplay.textContent = formatTotalLapsed(totalMinutes);

    const clipsWithUrls = clips.map((clip) => (
        user ? clip : { ...clip, videoUrl: URL.createObjectURL(clip.videoBlob) }
    ));

    if (generation !== timelapseRenderGeneration) {
        clipsWithUrls.filter((clip) => !user && clip.videoUrl).forEach((clip) => URL.revokeObjectURL(clip.videoUrl));
        return;
    }

    localTimelapseUrls.forEach((url) => URL.revokeObjectURL(url));
    localTimelapseUrls = user ? [] : clipsWithUrls.map((clip) => clip.videoUrl).filter(Boolean);
    timelapseGallery.replaceChildren();

    if (clipsWithUrls.length === 0) {
        timelapseGallery.innerHTML = `
            <div class="timelapseEmpty">
                No timelapses yet! Choose a recording method or click <strong>Upload Lapse</strong> to add a clip.
            </div>
        `;
        return;
    }

    clipsWithUrls.forEach((clip) => {
        const card = document.createElement('div');
        card.className = 'timelapseCard';
        const video = document.createElement('video');
        video.controls = true;
        video.muted = true;
        video.loop = true;
        video.playsInline = true;
        video.preload = 'metadata';
        if (user) {
            const cachedUrl = cloudTimelapseUrls.get(clip.storagePath);
            if (cachedUrl) {
                video.src = cachedUrl;
            } else {
                const loadButton = document.createElement('button');
                loadButton.type = 'button';
                loadButton.className = 'miniPurpleBtn loadTimelapseBtn';
                loadButton.textContent = 'Load video';
                loadButton.addEventListener('click', async () => {
                    loadButton.disabled = true;
                    loadButton.textContent = 'Loading video...';
                    try {
                        const blob = await getBlob(storageRef(storage, clip.storagePath));
                        const videoUrl = URL.createObjectURL(blob);
                        if (window.currentUser?.uid !== user.uid) {
                            URL.revokeObjectURL(videoUrl);
                            return;
                        }
                        cloudTimelapseUrls.set(clip.storagePath, videoUrl);
                        video.src = videoUrl;
                        loadButton.hidden = true;
                    } catch (error) {
                        loadButton.disabled = false;
                        loadButton.textContent = 'Retry loading video';
                        timelapseUploadStatus.textContent = `Could not load the video: ${error.message}`;
                    }
                });
                card.appendChild(loadButton);
            }
        } else if (clip.videoUrl) {
            video.src = clip.videoUrl;
        }

        const meta = document.createElement('div');
        meta.className = 'tlCardMeta';
        const title = document.createElement('p');
        title.className = 'tlCardTitle';
        title.textContent = clip.title;
        title.title = clip.title;
        const deleteButton = document.createElement('button');
        deleteButton.type = 'button';
        deleteButton.className = 'deleteCourseBtn';
        deleteButton.title = 'Delete clip';
        deleteButton.textContent = '×';
        meta.append(title, deleteButton);

        const stats = document.createElement('div');
        stats.className = 'tlCardStats';
        const duration = document.createElement('span');
        duration.className = 'tlDurationTag';
        duration.textContent = `${clip.minutes} mins`;
        const date = document.createElement('span');
        date.textContent = clip.date;
        stats.append(duration, date);

        deleteButton.addEventListener('click', async () => {
            deleteButton.disabled = true;
            try {
                await deleteTimelapseClip(clip);
                timelapseUploadStatus.textContent = 'Timelapse deleted.';
                await renderTimelapseCollection();
            } catch (error) {
                deleteButton.disabled = false;
                timelapseUploadStatus.textContent = `Could not delete the timelapse: ${error.message}`;
            }
        });

        card.append(video, meta, stats);
        timelapseGallery.appendChild(card);
    });
}

function updateRecordingControls(isBusy, isRecording) {
    startTimelapseRecordingBtn.disabled = isBusy;
    stopTimelapseRecordingBtn.disabled = !isRecording;
    timelapseMethodSelect.disabled = isBusy;
    toggleUploadBtn.disabled = isBusy;
}

async function startTimelapseRecording() {
    const method = timelapseMethodSelect.value;
    const mediaDevices = navigator.mediaDevices;

    if (typeof MediaRecorder === 'undefined') {
        timelapseRecordingStatus.textContent = 'Video recording is not supported by this browser.';
        return;
    }

    if (!mediaDevices || (method === 'screen' && !mediaDevices.getDisplayMedia) ||
        (method === 'webcam' && !mediaDevices.getUserMedia)) {
        timelapseRecordingStatus.textContent = 'This recording method is not supported in this browser or page context.';
        return;
    }

    updateRecordingControls(true, false);
    timelapseRecordingStatus.textContent = 'Waiting for recording permission...';

    try {
        activeRecordingStream = method === 'screen'
            ? await mediaDevices.getDisplayMedia({ video: true, audio: false })
            : await mediaDevices.getUserMedia({ video: true, audio: false });

        timelapseRecordingPreview.srcObject = activeRecordingStream;
        timelapseRecordingPreview.hidden = false;

        const recorder = new MediaRecorder(activeRecordingStream);
        activeMediaRecorder = recorder;
        recordingChunks = [];
        recordingStartedAt = Date.now();

        recorder.addEventListener('dataavailable', (event) => {
            if (event.data.size > 0) recordingChunks.push(event.data);
        });
        recorder.addEventListener('error', (event) => {
            timelapseRecordingStatus.textContent = `Recording error: ${event.error?.message || 'Unknown recording error.'}`;
        });
        recorder.addEventListener('stop', async () => {
            const elapsedMs = Date.now() - recordingStartedAt;
            const videoBlob = new Blob(recordingChunks, { type: recorder.mimeType || 'video/webm' });
            const recordingStream = activeRecordingStream;
            activeRecordingStream = null;
            activeMediaRecorder = null;
            recordingChunks = [];
            recordingStartedAt = 0;
            timelapseRecordingPreview.srcObject = null;
            timelapseRecordingPreview.hidden = true;
            if (recordingStream) recordingStream.getTracks().forEach((track) => track.stop());
            updateRecordingControls(true, false);

            if (!videoBlob.size) {
                updateRecordingControls(false, false);
                timelapseRecordingStatus.textContent = 'No video was captured. Please try recording again.';
                return;
            }

            const newClip = {
                id: Date.now(),
                title: timelapseRecordingTitle.value.trim() || 'Study session',
                minutes: Math.max(1, Math.ceil(elapsedMs / 60000)),
                date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
                videoBlob
            };

            timelapseRecordingStatus.textContent = 'Saving recording...';
            try {
                await saveTimelapseClip(newClip, (message) => {
                    timelapseRecordingStatus.textContent = message;
                });
                await renderTimelapseCollection();
                updateRecordingControls(false, false);
                timelapseRecordingTitle.value = '';
                timelapseRecordingStatus.textContent = 'Recording saved to your timelapse gallery.';
            } catch (error) {
                updateRecordingControls(false, false);
                timelapseRecordingStatus.textContent = `Could not save recording: ${error.message}`;
            }
        });

        activeRecordingStream.getTracks().forEach((track) => {
            track.addEventListener('ended', () => stopTimelapseRecording(true));
        });
        recorder.start(1000);
        updateRecordingControls(true, true);
        timelapseRecordingStatus.textContent = 'Recording in progress. Stop & Save to add the clip to your gallery.';
    } catch (error) {
        if (activeRecordingStream) activeRecordingStream.getTracks().forEach((track) => track.stop());
        activeRecordingStream = null;
        activeMediaRecorder = null;
        timelapseRecordingPreview.srcObject = null;
        timelapseRecordingPreview.hidden = true;
        updateRecordingControls(false, false);
        timelapseRecordingStatus.textContent = `Could not start recording: ${error.message}`;
    }
}

function stopTimelapseRecording(sourceEnded = false) {
    if (!activeMediaRecorder || activeMediaRecorder.state !== 'recording') return;

    stopTimelapseRecordingBtn.disabled = true;
    timelapseRecordingStatus.textContent = sourceEnded
        ? 'Capture ended. Saving recording...'
        : 'Saving recording...';
    activeMediaRecorder.stop();
}

uploadTimelapseForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = tlVideoInput.files[0];
    if (!file) return;

    const newClip = {
        id: Date.now(),
        title: tlTitleInput.value.trim(),
        minutes: Number(tlMinutesInput.value) || 0,
        date: new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        videoBlob: file
    };

    const saveButton = uploadTimelapseForm.querySelector('button[type="submit"]');
    saveButton.disabled = true;
    timelapseUploadStatus.textContent = window.currentUser
        ? 'Uploading timelapse to your Google account...'
        : 'Saving timelapse on this device...';
    try {
        await saveTimelapseClip(newClip, (message) => {
            timelapseUploadStatus.textContent = message;
        });
        uploadTimelapseForm.reset();
        uploadTimelapseForm.hidden = true;
        timelapseUploadStatus.textContent = 'Timelapse saved.';
        await renderTimelapseCollection();
    } catch (error) {
        timelapseUploadStatus.textContent = `Could not save the timelapse: ${error.message}`;
    } finally {
        saveButton.disabled = false;
    }
});

window.addEventListener('pomodoro-auth-state', (event) => {
    setActiveTimelapseUser(event.detail.user);
});

renderTimelapseCollection();

// --- SPOTIFY WEB API PLAYER ---
const SPOTIFY_CLIENT_ID = "174e99e4a58d4be7b0f7adc439360e58";

const spotifyAccessTokenStorageKey = "spotifyAccessToken";
const spotifyRefreshTokenStorageKey = "spotifyRefreshToken";
const spotifyTokenExpiryStorageKey = "spotifyTokenExpiresAt";
const spotifyCodeVerifierStorageKey = "spotifyCodeVerifier";
const spotifyAuthStateStorageKey = "spotifyAuthState";

const spotifyScopes =
    "user-read-currently-playing user-read-playback-state user-modify-playback-state";

const spotifyRedirectUriText = document.getElementById("spotifyRedirectUri");
const spotifyConnectButton = document.getElementById("spotifyConnectButton");
const spotifyDisconnectButton = document.getElementById("spotifyDisconnectButton");
const spotifyPlayerContent = document.getElementById("spotifyPlayerContent");
const spotifyStatus = document.getElementById("spotifyStatus");
const spotifyDeviceSelect = document.getElementById("spotifyDeviceSelect");
const spotifyNowPlayingArt = document.getElementById("spotifyNowPlayingArt");
const spotifyNowPlayingTitle = document.getElementById("spotifyNowPlayingTitle");
const spotifyNowPlayingArtist = document.getElementById("spotifyNowPlayingArtist");
const spotifyPlayPauseButton = document.getElementById("spotifyPlayPauseButton");
const spotifyPreviousButton = document.getElementById("spotifyPreviousButton");
const spotifyNextButton = document.getElementById("spotifyNextButton");
const spotifyRefreshButton = document.getElementById("spotifyRefreshButton");
const spotifySearchForm = document.getElementById("spotifySearchForm");
const spotifySearchInput = document.getElementById("spotifySearchInput");
const spotifySearchResults = document.getElementById("spotifySearchResults");

let spotifyPlaybackState = null;

function getSpotifyRedirectUri() {
    const isLocalhost = ["localhost", "127.0.0.1"].includes(window.location.hostname);

    if (window.location.protocol !== "https:" && !isLocalhost) {
        return "";
    }

    return `${window.location.origin}${window.location.pathname}`;
}

function setSpotifyStatus(message, isError = false) {
    spotifyStatus.textContent = message;
    spotifyStatus.classList.toggle("is-error", isError);
}

function getSpotifyClientId() {
    return SPOTIFY_CLIENT_ID;
}

function clearSpotifySession() {
    [
        spotifyAccessTokenStorageKey,
        spotifyRefreshTokenStorageKey,
        spotifyTokenExpiryStorageKey,
        spotifyCodeVerifierStorageKey,
        spotifyAuthStateStorageKey,
    ].forEach((key) => sessionStorage.removeItem(key));
    spotifyPlaybackState = null;
}

function updateSpotifyConnectionUI() {
    const connected = Boolean(
        sessionStorage.getItem(spotifyAccessTokenStorageKey) ||
        sessionStorage.getItem(spotifyRefreshTokenStorageKey)
    );

    spotifyPlayerContent.hidden = !connected;
    spotifyConnectButton.hidden = connected;
    spotifyDisconnectButton.hidden = !connected;
    spotifyConnectButton.disabled = !getSpotifyRedirectUri();
}

function encodeSpotifyBytes(bytes) {
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function createSpotifyRandomString(byteLength) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    return encodeSpotifyBytes(bytes);
}

function cleanSpotifyCallbackParams() {
    const url = new URL(window.location.href);
    ["code", "state", "error"].forEach((key) => url.searchParams.delete(key));
    window.history.replaceState(window.history.state, "", url);
}

async function beginSpotifyAuthorization() {
    const clientId = SPOTIFY_CLIENT_ID;
    const redirectUri = getSpotifyRedirectUri();

    if (!redirectUri || (!window.isSecureContext &&
        !["localhost", "127.0.0.1"].includes(window.location.hostname))) {
        setSpotifyStatus("Spotify sign-in needs the deployed HTTPS site.", true);
        return;
    }

    try {
        const verifier = createSpotifyRandomString(64);
        const state = createSpotifyRandomString(32);

        const digest = await crypto.subtle.digest(
            "SHA-256",
            new TextEncoder().encode(verifier)
        );

        const challenge = encodeSpotifyBytes(new Uint8Array(digest));

        sessionStorage.setItem(spotifyCodeVerifierStorageKey, verifier);
        sessionStorage.setItem(spotifyAuthStateStorageKey, state);

        const authorizeUrl = new URL("https://accounts.spotify.com/authorize");

        authorizeUrl.searchParams.set("client_id", clientId);
        authorizeUrl.searchParams.set("response_type", "code");
        authorizeUrl.searchParams.set("redirect_uri", redirectUri);
        authorizeUrl.searchParams.set("state", state);
        authorizeUrl.searchParams.set("scope", spotifyScopes);
        authorizeUrl.searchParams.set("code_challenge_method", "S256");
        authorizeUrl.searchParams.set("code_challenge", challenge);

        window.location.assign(authorizeUrl);

    } catch (error) {
        setSpotifyStatus(`Could not start Spotify sign-in: ${error.message}`, true);
    }
}

function saveSpotifyTokenResponse(tokenData) {
    if (!tokenData.access_token) throw new Error("Spotify did not return an access token.");
    sessionStorage.setItem(spotifyAccessTokenStorageKey, tokenData.access_token);
    sessionStorage.setItem(
        spotifyTokenExpiryStorageKey,
        String(Date.now() + (Number(tokenData.expires_in) || 3600) * 1000)
    );
    if (tokenData.refresh_token) {
        sessionStorage.setItem(spotifyRefreshTokenStorageKey, tokenData.refresh_token);
    }
}

async function requestSpotifyToken(body) {
    const response = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body
    });
    const tokenData = await response.json().catch(() => null);
    if (!response.ok) {
        throw new Error(tokenData?.error_description || tokenData?.error || `Spotify token request failed (${response.status}).`);
    }
    return tokenData;
}

async function finishSpotifyAuthorization() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get("code");
    const callbackError = params.get("error");
    const expectedState = sessionStorage.getItem(spotifyAuthStateStorageKey);
    if ((!code && !callbackError) || !expectedState) return;

    try {
        if (params.get("state") !== expectedState) {
            throw new Error("Spotify sign-in state did not match. Please connect again.");
        }
        if (callbackError) {
            throw new Error(callbackError === "access_denied"
                ? "Spotify sign-in was cancelled."
                : `Spotify authorization failed: ${callbackError}`);
        }

        const verifier = sessionStorage.getItem(spotifyCodeVerifierStorageKey);
        const clientID = SPOTIFY_CLIENT_ID;
        if (!verifier || !clientID || !code) throw new Error("Spotify sign-in could not be completed. Please connect again.");

        const tokenData = await requestSpotifyToken(new URLSearchParams({
            grant_type: "authorization_code",
            code,
            redirect_uri: getSpotifyRedirectUri(),
            client_id: clientID,
            code_verifier: verifier
        }));
        saveSpotifyTokenResponse(tokenData);
        updateSpotifyConnectionUI();
        setSpotifyStatus("Connected to Spotify.");
    } catch (error) {
        clearSpotifySession();
        setSpotifyStatus(error.message, true);
    } finally {
        sessionStorage.removeItem(spotifyCodeVerifierStorageKey);
        sessionStorage.removeItem(spotifyAuthStateStorageKey);
        cleanSpotifyCallbackParams();
        updateSpotifyConnectionUI();
    }

    // Finish sign-in, then sync Spotify automatically.
finishSpotifyAuthorization();

// Refresh song, album art, and available devices automatically.
let spotifySyncTimer = null;
let spotifySyncRunning = false;

async function automaticSpotifySync() {
    if (
        document.hidden ||
        spotifySyncRunning ||
        !sessionStorage.getItem(spotifyAccessTokenStorageKey)
    ) {
        return;
    }

    spotifySyncRunning = true;

    try {
        await refreshSpotifyPlayback();
    } finally {
        spotifySyncRunning = false;
    }
}

// Initial sync
automaticSpotifySync();

// Update playback every 10 seconds
spotifySyncTimer = setInterval(automaticSpotifySync, 10000);

// Sync immediately when the user returns to the tab
document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
        automaticSpotifySync();
    }
});

// Sync when the user returns to the page
window.addEventListener("focus", automaticSpotifySync);
}

async function refreshSpotifyAccessToken() {
    const refreshToken = sessionStorage.getItem(spotifyRefreshTokenStorageKey);
    const clientID = SPOTIFY_CLIENT_ID;
    if (!refreshToken || !clientID) {
        clearSpotifySession();
        updateSpotifyConnectionUI();
        throw new Error("Spotify session expired. Connect again.");
    }

    const tokenData = await requestSpotifyToken(new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientID
    }));
    saveSpotifyTokenResponse(tokenData);
    return tokenData.access_token;
}

async function getSpotifyAccessToken(forceRefresh = false) {
    const accessToken = sessionStorage.getItem(spotifyAccessTokenStorageKey);
    const expiresAt = Number(sessionStorage.getItem(spotifyTokenExpiryStorageKey)) || 0;
    if (!forceRefresh && accessToken && expiresAt > Date.now() + 60000) return accessToken;
    return refreshSpotifyAccessToken();
}

async function spotifyApiRequest(path, options = {}) {
    const makeRequest = (token) => fetch(`https://api.spotify.com/v1${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });

    let response = await makeRequest(await getSpotifyAccessToken());
    if (response.status === 401) {
        response = await makeRequest(await refreshSpotifyAccessToken());
    }

    if (response.status === 204) return null;
    const responseData = await response.json().catch(() => null);
    if (!response.ok) {
        if (response.status === 403) {
            throw new Error("Spotify denied playback. Premium and the requested playback permissions are required.");
        }
        if (response.status === 404) {
            throw new Error("No Spotify playback device is available. Open Spotify on a device and try again.");
        }
        throw new Error(responseData?.error?.message || `Spotify request failed (${response.status}).`);
    }
    return responseData;
}

function renderSpotifyDevices(devices = []) {
    const previousDeviceId = spotifyDeviceSelect.value;
    spotifyDeviceSelect.replaceChildren();
    const defaultOption = document.createElement("option");
    defaultOption.value = "";
    defaultOption.textContent = devices.length ? "Active Spotify device" : "No Spotify devices found";
    spotifyDeviceSelect.appendChild(defaultOption);

    devices.forEach((device) => {
        const option = document.createElement("option");
        option.value = device.id;
        option.textContent = `${device.name}${device.is_active ? " (active)" : ""}`;
        spotifyDeviceSelect.appendChild(option);
    });

    const selectedDevice = devices.find((device) => device.id === previousDeviceId) ||
        devices.find((device) => device.is_active);
    if (selectedDevice) spotifyDeviceSelect.value = selectedDevice.id;
}

function renderSpotifyPlayback(playback) {
    spotifyPlaybackState = playback;
    const item = playback?.item;
    if (!item) {
        spotifyNowPlayingArt.hidden = true;
        spotifyNowPlayingTitle.textContent = "Nothing playing";
        spotifyNowPlayingArtist.textContent = "Start playback on a Spotify device or choose a search result.";
        spotifyPlayPauseButton.textContent = "Play";
        return;
    }

    const imageUrl = item.album?.images?.[0]?.url || "";
    spotifyNowPlayingArt.src = imageUrl;
    spotifyNowPlayingArt.hidden = !imageUrl;
    spotifyNowPlayingTitle.textContent = item.name || "Unknown track";
    spotifyNowPlayingArtist.textContent = (item.artists || []).map((artist) => artist.name).join(", ");
    spotifyPlayPauseButton.textContent = playback.is_playing ? "Pause" : "Play";
}

async function refreshSpotifyPlayback() {
    try {
        const [playback, deviceData] = await Promise.all([
            spotifyApiRequest("/me/player/currently-playing"),
            spotifyApiRequest("/me/player/devices")
        ]);
        renderSpotifyPlayback(playback);
        renderSpotifyDevices(deviceData?.devices || []);
        setSpotifyStatus(playback?.item ? "Spotify playback is connected." : "Connected. Choose a track or start playback in Spotify.");
    } catch (error) {
        setSpotifyStatus(error.message, true);
    }
}

function getSpotifyDeviceQuery() {
    return spotifyDeviceSelect.value
        ? `?device_id=${encodeURIComponent(spotifyDeviceSelect.value)}`
        : "";
}

async function runSpotifyPlaybackCommand(label, path, method, body) {
    try {
        setSpotifyStatus(`${label}...`);
        await spotifyApiRequest(`${path}${getSpotifyDeviceQuery()}`, {
            method,
            ...(body ? { body: JSON.stringify(body) } : {})
        });
        await refreshSpotifyPlayback();
    } catch (error) {
        setSpotifyStatus(error.message, true);
    }
}

function renderSpotifySearchResults(tracks) {
    spotifySearchResults.replaceChildren();
    if (!tracks.length) {
        const emptyMessage = document.createElement("p");
        emptyMessage.className = "spotifySetupHint";
        emptyMessage.textContent = "No tracks found. Try another search.";
        spotifySearchResults.appendChild(emptyMessage);
        return;
    }

    tracks.forEach((track) => {
        const listItem = document.createElement("div");
        listItem.setAttribute("role", "listitem");
        const playButton = document.createElement("button");
        playButton.type = "button";
        playButton.className = "spotifySearchResult";
        playButton.setAttribute("aria-label", `Play ${track.name} by ${(track.artists || []).map((artist) => artist.name).join(", ")}`);

        const coverUrl = track.album?.images?.[2]?.url || track.album?.images?.[0]?.url;
        if (coverUrl) {
            const cover = document.createElement("img");
            cover.src = coverUrl;
            cover.alt = "";
            cover.loading = "lazy";
            cover.referrerPolicy = "no-referrer";
            playButton.appendChild(cover);
        }

        const text = document.createElement("span");
        const title = document.createElement("strong");
        title.textContent = track.name || "Unknown track";
        const artist = document.createElement("small");
        artist.textContent = (track.artists || []).map((item) => item.name).join(", ");
        text.append(title, artist);
        playButton.appendChild(text);
        playButton.addEventListener("click", () => {
            runSpotifyPlaybackCommand("Starting track", "/me/player/play", "PUT", { uris: [track.uri] });
        });
        listItem.appendChild(playButton);
        spotifySearchResults.appendChild(listItem);
    });
}

spotifyRedirectUriText.textContent =
    getSpotifyRedirectUri() || "Open the deployed HTTPS site to get this URI.";

updateSpotifyConnectionUI();

if (!getSpotifyRedirectUri()) {
    setSpotifyStatus(
        "Use the deployed HTTPS site to connect Spotify. Playback requires Spotify Premium and an available Spotify device."
    );
}


spotifyConnectButton.addEventListener("click", beginSpotifyAuthorization);
spotifyDisconnectButton.addEventListener("click", () => {
    clearSpotifySession();
    updateSpotifyConnectionUI();
    setSpotifyStatus("Disconnected from Spotify.");
});

spotifySearchForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const searchTerm = spotifySearchInput.value.trim();
    if (!searchTerm) return;

    setSpotifyStatus("Searching Spotify...");
    try {
        const result = await spotifyApiRequest(`/search?type=track&limit=6&q=${encodeURIComponent(searchTerm)}`);
        const tracks = result?.tracks?.items || [];
        renderSpotifySearchResults(tracks);
        setSpotifyStatus(tracks.length ? "Choose a track to play on your Spotify device." : "No tracks found.");
    } catch (error) {
        setSpotifyStatus(error.message, true);
    }
});

spotifyPlayPauseButton.addEventListener("click", () => {
    const action = spotifyPlaybackState?.is_playing
        ? { label: "Pausing playback", path: "/me/player/pause", method: "PUT" }
        : { label: "Starting playback", path: "/me/player/play", method: "PUT" };
    runSpotifyPlaybackCommand(action.label, action.path, action.method);
});
spotifyPreviousButton.addEventListener("click", () => {
    runSpotifyPlaybackCommand("Skipping to the previous track", "/me/player/previous", "POST");
});
spotifyNextButton.addEventListener("click", () => {
    runSpotifyPlaybackCommand("Skipping to the next track", "/me/player/next", "POST");
});
spotifyRefreshButton.addEventListener("click", refreshSpotifyPlayback);

finishSpotifyAuthorization();
if (sessionStorage.getItem(spotifyAccessTokenStorageKey)) {
    refreshSpotifyPlayback();
}
