# pomodoro-timer

this is a study hub for me (and maybe my friends!)

## features:
+ customizable pomodoro timer (adjust the length yourself)
+ to-do list 
+ background study sounds
    + white noise
    + brown noise
    + pink noise
    + rain sounds
    + bird sounds
    + keyboard sounds
+ change background depending on mood 
    + space
    + lake
    + mountain
    + 2 cities
    + forest
+ time and date shown
+ daily fact (api: https://uselessfacts.jsph.pl/api/v2/facts/today)
+ stats over time (sessions per day, etc.)

## future updates:
+ color scheme to change with background
+ custom cursor within the pomodoro
+ pop out window
+ more sounds and backgrounds
+ choices in notification sound
+ animations (maybe even pets)

## update timeline:
+ v1 pomodoro: Sept 6, 2026

## stack:
this was made with html/css and javascript
+ html: overall format and elements
+ css: styling and transitions
+ javascript: the actual engine

## Friends setup:
Friend requests use Firebase Authentication and Cloud Firestore. Enable Google as a sign-in provider in Firebase Authentication, add the deployed site domain to Authorized domains, and create/enable a Firestore database. Publish the rules in `firestore.rules` from Firestore Database > Rules. Each person must sign in with Google once so the app can register their email for lookup. Requests appear live in the recipient's Incoming requests list and must be accepted before both users are listed as friends.

## Google account data and cross-device access:
Sign in with Google to sync tasks, courses, timer statistics, and preferences through private, UID-scoped Firestore documents. Friends and friend requests already use Firestore. Existing browser data is copied to the account when that account has no cloud copy for that dataset. Signed-out guest data remains local to the current browser.

Timelapse details are stored in Firestore and video files are stored in Firebase Storage. Enable Storage for the Firebase project, then publish `storage.rules` from Firebase Console > Storage > Rules. Publish the updated `firestore.rules` as well. Configure the Storage bucket's CORS policy with `gcloud storage buckets update gs://sundaydoodles-ee38a.firebasestorage.app --cors-file=storage.cors.json`; replace the wildcard origin in that file with the deployed site's origin for a narrower policy. Cloud sync and remote timelapse access require an internet connection.

## credits:
+ claude sonnet: initial tutorial and guide (stack, etc.)
+ gpt: debugging
+ google: teaching me how to code all the features