import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithRedirect, getRedirectResult, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc } from 'firebase/firestore';
import {
  Home,
  Flame,
  MessageCircle,
  CreditCard,
  Shield,
  UserCheck,
  BadgeCheck,
  PlaySquare,
  Search,
} from 'lucide-react';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './firebase';
import { AppView, Match, Profile } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingView } from './components/LandingView';
import { OnboardingView } from './components/OnboardingView';
import { SwipeDeckView } from './components/SwipeDeckView';
import { PhotoFeedView } from './components/PhotoFeedView';
import { VideosFeedView } from './components/VideosFeedView';
import { MatchesChatView } from './components/MatchesChatView';
import { ServicesView } from './components/ServicesView';
import { PersonalProfileView } from './components/PersonalProfileView';
import { AdminPanelView } from './components/AdminPanelView';
import { SafeImage } from './components/SafeImage';
import { NotificationsMenu } from './components/NotificationsMenu';

export function AppContent() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState('');
  const [activeView, setActiveView] = useState<AppView>('photos');
  const [viewingUserId, setViewingUserId] = useState<string | null>(null);
  const [prevView, setPrevView] = useState<AppView>('photos');
  const [focusMatchId, setFocusMatchId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    testConnection();
    getRedirectResult(auth).catch((err) => setAuthError(err instanceof Error ? err.message : 'Sign-in failed.'));
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setIsAdmin(false);
        setAuthReady(true);
        return;
      }

      setProfileLoading(true);
      try {
        const emailMatch =
          nextUser.emailVerified && nextUser.email === BOOTSTRAPPED_ADMIN_EMAIL;
        let adminFlag = emailMatch;

        if (!adminFlag && nextUser.emailVerified) {
          const adminDoc = await getDoc(doc(db, 'admins', nextUser.uid));
          adminFlag = adminDoc.exists();
        }
        setIsAdmin(adminFlag);

        const profileSnap = await getDoc(doc(db, 'profiles', nextUser.uid));
        if (profileSnap.exists()) {
          setProfile(profileSnap.data() as Profile);
        } else {
          setProfile(null);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `profiles/${nextUser.uid}`);
      } finally {
        setProfileLoading(false);
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithRedirect(auth, googleProvider);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setAuthError(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleEmailAuth = async (email: string, password: string, mode: 'register' | 'login') => {
    setSigningIn(true);
    setAuthError('');
    try {
      if (mode === 'register') {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      const messages: Record<string, string> = {
        'auth/email-already-in-use': 'This email already has an account. Please log in.',
        'auth/invalid-email': 'Please enter a valid email address.',
        'auth/weak-password': 'Use a password with at least 6 characters.',
        'auth/invalid-credential': 'Incorrect email or password.',
        'auth/user-not-found': 'No account found. Please create an account.',
        'auth/wrong-password': 'Incorrect email or password.',
        'auth/too-many-requests': 'Too many attempts. Please try again later.',
        'auth/operation-not-allowed': 'Email/password sign-in is not enabled in Firebase yet.'
      };
      setAuthError(messages[code] || (err instanceof Error ? err.message : 'Email sign-in failed.'));
    } finally {
      setSigningIn(false);
    }
  };
  const handleSignOut = async () => {
    await signOut(auth);
    setActiveView('photos');
    setFocusMatchId(null);
  };

  const handleOpenMatchChat = (match: Match) => {
    setFocusMatchId(match.matchId);
    setActiveView('matches');
  };

  const handleOpenMemberProfile = (userId: string) => {
    if (userId === profile?.userId) {
      setViewingUserId(null);
      setActiveView('profile');
      return;
    }
    if (activeView !== 'member_profile') {
      setPrevView(activeView);
    }
    setViewingUserId(userId);
    setActiveView('member_profile');
  };

  if (!authReady || profileLoading) {
    return (
      <div className="min-h-screen bg-[#F0F2F5] flex items-center justify-center">
        <div className="text-center">
          <p className="text-3xl font-bold text-[#1877F2] mb-1">gusii meet</p>
          <p className="text-xs text-[#65676B]">Loading your page...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <LandingView
        onSignIn={handleSignIn}
        onEmailAuth={handleEmailAuth}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  if (window.location.pathname === '/admin') {
    if (!isAdmin) {
      return (
        <div className="min-h-screen bg-[#F0F2F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white rounded-xl p-8 text-center">
            <h2 className="text-2xl font-bold mb-3">Admin access required</h2>
            <p className="text-sm text-[#65676B] mb-5">
              You must sign in with an authorized administrator account.
            </p>
            <a href="/" className="text-[#1877F2] font-semibold">
              Return to Gusii Meet
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-screen bg-[#F0F2F5]">
        <AdminPanelView adminUid={user.uid} />
      </div>
    );
  }
  if (!profile) {
    return (
      <OnboardingView
        user={user}
        onComplete={(newProfile) => setProfile(newProfile)}
        onSignOut={handleSignOut}
      />
    );
  }

  if (profile.accountStatus === 'suspended' && !isAdmin) {
    return (
      <div className="min-h-screen bg-[#F0F2F5] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E4E6EB] rounded-xl p-8 text-center">
          <h2 className="text-2xl font-bold text-[#050505] mb-2">Account suspended</h2>
          <p className="text-sm text-[#65676B] mb-6">
            Your account is currently suspended pending administrator safety review.
          </p>
          <button
            onClick={handleSignOut}
            className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#E4E6EB] hover:bg-[#D8DADF] cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const navItems: { id: AppView; label: string; icon: React.ElementType }[] = isAdmin
    ? [
        { id: 'photos', label: 'Feed', icon: Home },
        { id: 'videos', label: 'Videos', icon: PlaySquare },
        { id: 'discover', label: 'Swipe', icon: Flame },
        { id: 'matches', label: 'Chats', icon: MessageCircle },
        { id: 'services', label: 'Services', icon: CreditCard },
      ]
    : [
        { id: 'photos', label: 'Feed', icon: Home },
        { id: 'videos', label: 'Videos', icon: PlaySquare },
        { id: 'discover', label: 'Swipe', icon: Flame },
        { id: 'matches', label: 'Chats', icon: MessageCircle },
        { id: 'services', label: 'Services', icon: CreditCard },
        { id: 'profile', label: 'Profile', icon: UserCheck },
      ];

  const mobileNavItems = navItems.filter((item) => item.id !== 'services');

  return (
    <div className="min-h-screen bg-[#F0F2F5] text-[#050505] pb-16 md:pb-8">
      {/* Classic Bold Facebook-Style Top Bar */}
      <header className="sticky top-0 z-30 bg-white border-b border-[#E4E6EB] shadow-[0_1px_4px_rgba(0,0,0,0.06)]">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-5 h-14 flex items-center justify-between gap-4">
          {/* Zone 1: Brand Wordmark + Search */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setActiveView('photos')}
              className="text-2xl font-bold tracking-tight text-[#1877F2] whitespace-nowrap shrink-0 cursor-pointer"
            >
              gusii meet
            </button>
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F0F2F5] w-48 xl:w-60">
              <Search className="w-4 h-4 text-[#65676B] shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (activeView !== 'photos') setActiveView('photos');
                }}
                placeholder="Search Kisii, breeds..."
                className="w-full bg-transparent text-xs text-[#050505] placeholder-[#65676B] focus:outline-none"
              />
            </div>
          </div>

          {/* Zone 2: Classic Facebook Center Tabs */}
          <nav className="hidden md:flex items-center h-full gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveView(item.id)}
                  className={`relative px-4 xl:px-5 flex items-center gap-2 text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    active
                      ? 'h-full text-[#1877F2]'
                      : 'text-[#65676B] hover:bg-[#F0F2F5] rounded-lg my-1 h-[48px]'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span>{item.label}</span>
                  {active && (
                    <span className="absolute bottom-0 inset-x-0 h-[3px] bg-[#1877F2] rounded-t-full" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Notifications Bell + Profile / Verify CTA */}
          <div className="flex items-center gap-2 shrink-0">
            <NotificationsMenu
              currentUserProfile={profile}
              onNavigate={(view) => setActiveView(view)}
            />
            <button
              onClick={() => setActiveView('profile')}
              className="inline-flex items-center gap-2 pl-1.5 pr-3.5 py-1 rounded-full bg-[#F0F2F5] hover:bg-[#E4E6EB] text-xs font-bold text-[#050505] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full overflow-hidden border border-[#CED0D4]">
                <SafeImage
                  src={profile.primaryPhotoUrl}
                  alt={profile.displayName}
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="hidden sm:inline">
                {profile.verificationStatus === 'approved' ? 'Verified' : 'Verify'}
              </span>
              {profile.verificationStatus === 'approved' && (
                <BadgeCheck className="w-3.5 h-3.5 text-[#1877F2]" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main>
        {activeView === 'photos' && (
          <PhotoFeedView
            currentUserProfile={profile}
            isAdmin={isAdmin}
            searchQuery={searchQuery}
            onNavigate={(view) => setActiveView(view)}
            onViewProfile={handleOpenMemberProfile}
          />
        )}
        {activeView === 'videos' && (
          <VideosFeedView
            currentUserProfile={profile}
            isAdmin={isAdmin}
            onViewProfile={handleOpenMemberProfile}
          />
        )}
        {activeView === 'discover' && (
          <SwipeDeckView
            currentUserProfile={profile}
            isAdmin={isAdmin}
            onGoToVerify={() => setActiveView('profile')}
            onOpenMatchChat={handleOpenMatchChat}
            onViewProfile={handleOpenMemberProfile}
          />
        )}
        {activeView === 'matches' && (
          <MatchesChatView
            currentUserProfile={profile}
            isAdmin={isAdmin}
            initialMatchId={focusMatchId}
          />
        )}
        {activeView === 'services' && (
          <ServicesView currentUserProfile={profile} />
        )}
        {activeView === 'profile' && (
          <PersonalProfileView
            currentUserProfile={profile}
            targetUserId={profile.userId}
            isAdmin={isAdmin}
            onProfileUpdated={(updated) => setProfile(updated)}
            onOpenMemberProfile={handleOpenMemberProfile}
            onOpenMatchChat={handleOpenMatchChat}
            onSignOut={handleSignOut}
          />
        )}
        {activeView === 'member_profile' && viewingUserId && (
          <PersonalProfileView
            currentUserProfile={profile}
            targetUserId={viewingUserId}
            isAdmin={isAdmin}
            onProfileUpdated={(updated) => setProfile(updated)}
            onOpenMemberProfile={handleOpenMemberProfile}
            onOpenMatchChat={handleOpenMatchChat}
            onBack={() => setActiveView(prevView)}
            onSignOut={handleSignOut}
          />
        )}
        {activeView === 'admin' && isAdmin && (
          <AdminPanelView adminUid={user.uid} />
        )}
      </main>

      {/* Mobile Fixed Bottom Tab Bar */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-[#E4E6EB]"
        aria-label="Primary mobile navigation"
      >
        <div className="grid grid-cols-5 items-center h-14">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveView(item.id)}
                className={`flex flex-col items-center justify-center h-full min-h-[44px] text-[10px] font-semibold cursor-pointer ${
                  active ? 'text-[#1877F2]' : 'text-[#65676B]'
                }`}
              >
                <Icon className="w-5 h-5 mb-0.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}






