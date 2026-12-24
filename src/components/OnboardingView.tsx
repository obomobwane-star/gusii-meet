import React, { useState } from 'react';
import { User } from 'firebase/auth';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { ShieldCheck, PawPrint, ArrowRight, ArrowLeft, Check } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Gender, LookingFor, PetSpecies, Profile } from '../types';
import { computeAgeFromDob, PET_TRAIT_OPTIONS, PRESET_PORTRAITS } from '../constants';
import { SafeImage } from './SafeImage';
import { GalleryMediaPicker } from './GalleryMediaPicker';
import { findPhoneLeakError } from '../lib/phoneGuard';

interface OnboardingViewProps {
  user: User;
  onComplete: (profile: Profile) => void;
  onSignOut: () => void;
}

export const OnboardingView: React.FC<OnboardingViewProps> = ({
  user,
  onComplete,
  onSignOut,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Step 1: Owner & Age Confirmation
  const [displayName, setDisplayName] = useState(user.displayName?.slice(0, 60) || '');
  const [dateOfBirth, setDateOfBirth] = useState('1995-06-15');
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [gender, setGender] = useState<Gender>('woman');
  const [lookingFor, setLookingFor] = useState<LookingFor>('everyone');
  const [city, setCity] = useState('Kisii, Kenya');
  const [neighborhood, setNeighborhood] = useState('');
  const [preferredTimes, setPreferredTimes] = useState('Weekend mornings & sunset walks');
  const [favoriteSpot, setFavoriteSpot] = useState('Milimani Garden Cafe · Kisii');
  const [bio, setBio] = useState('');

  // Step 2: Pet & Primary Photo
  const [primaryPhotoUrl, setPrimaryPhotoUrl] = useState(PRESET_PORTRAITS[0].url);
  const [customPhotoUrl, setCustomPhotoUrl] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [petName, setPetName] = useState('');
  const [petSpecies, setPetSpecies] = useState<PetSpecies>('dog');
  const [petBreed, setPetBreed] = useState('');
  const [petAge, setPetAge] = useState('');
  const [petPersonality, setPetPersonality] = useState<string[]>(['Social', 'Playful']);
  const [petBio, setPetBio] = useState('');
  const [petVaccinated, setPetVaccinated] = useState(true);

  // Step 3: Private Safety Contact
  const [phone, setPhone] = useState('');
  const [emergencyContactName, setEmergencyContactName] = useState('');
  const [emergencyContactPhone, setEmergencyContactPhone] = useState('');
  const [photoPromise, setPhotoPromise] = useState(false);

  const computedAge = computeAgeFromDob(dateOfBirth);

  const toggleTrait = (trait: string) => {
    setPetPersonality((prev) => {
      if (prev.includes(trait)) return prev.filter((t) => t !== trait);
      if (prev.length >= 6) return prev;
      return [...prev, trait];
    });
  };

  const validateStep1 = (): boolean => {
    if (displayName.trim().length < 2) {
      setError('Please enter your display name (at least 2 characters).');
      return false;
    }
    if (!computedAge || computedAge < 18 || computedAge > 100) {
      setError('You must be at least 18 years old to join Gusii Meet.');
      return false;
    }
    if (!ageConfirmed) {
      setError('Please confirm that you are 18 years of age or older.');
      return false;
    }
    if (city.trim().length < 2) {
      setError('Please enter your city.');
      return false;
    }
    if (preferredTimes.trim().length < 2) {
      setError('Please share your preferred playdate time window.');
      return false;
    }
    if (bio.trim().length < 10) {
      setError('Please write a short bio (at least 10 characters).');
      return false;
    }
    const leak = findPhoneLeakError({
      'Display name': displayName,
      City: city,
      Neighborhood: neighborhood,
      'Preferred times': preferredTimes,
      'Favorite spot': favoriteSpot,
      Bio: bio,
    });
    if (leak) {
      setError(leak);
      return false;
    }
    setError('');
    return true;
  };

  const validateStep2 = (): boolean => {
    const activeUrl = customPhotoUrl.trim() || primaryPhotoUrl;
    if (!activeUrl.startsWith('/src/assets/images/') && !activeUrl.startsWith('https://')) {
      setError('Primary photo URL must be a preset portrait or start with https://');
      return false;
    }
    if (petName.trim().length < 1) {
      setError('Please enter your pet’s name.');
      return false;
    }
    if (petBreed.trim().length < 2) {
      setError('Please enter your pet’s breed.');
      return false;
    }
    if (petAge.trim().length < 1) {
      setError('Please enter your pet’s age.');
      return false;
    }
    if (petPersonality.length < 1) {
      setError('Select at least one personality trait for your pet.');
      return false;
    }
    const leak = findPhoneLeakError({
      'Pet name': petName,
      'Pet breed': petBreed,
      'Pet bio': petBio,
    });
    if (leak) {
      setError(leak);
      return false;
    }
    setError('');
    return true;
  };

  const handleFinish = async () => {
    if (!validateStep1() || !validateStep2() || !computedAge) return;
    if (!photoPromise) {
      setError('Please confirm your primary photo prominently features your pet alongside you.');
      return;
    }
    setSaving(true);
    setError('');

    const finalPhotoUrl = (customPhotoUrl.trim() || primaryPhotoUrl).slice(0, 1000);
    const cleanProfile: Omit<Profile, 'createdAt' | 'updatedAt'> = {
      userId: user.uid,
      displayName: displayName.trim().slice(0, 60),
      age: computedAge,
      ageConfirmed: true,
      gender,
      lookingFor,
      city: city.trim().slice(0, 80),
      ...(neighborhood.trim() ? { neighborhood: neighborhood.trim().slice(0, 80) } : {}),
      preferredTimes: preferredTimes.trim().slice(0, 100),
      ...(favoriteSpot.trim() ? { favoriteSpot: favoriteSpot.trim().slice(0, 100) } : {}),
      bio: bio.trim().slice(0, 500),
      primaryPhotoUrl: finalPhotoUrl,
      petName: petName.trim().slice(0, 50),
      petSpecies,
      petBreed: petBreed.trim().slice(0, 80),
      petAge: petAge.trim().slice(0, 30),
      petPersonality: petPersonality.slice(0, 6),
      ...(petBio.trim() ? { petBio: petBio.trim().slice(0, 400) } : {}),
      petVaccinated,
      verificationStatus: 'unverified',
      accountStatus: 'active',
      membershipTier: 'free',
      isSampleProfile: false,
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'profiles', user.uid), {
        ...cleanProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'userPrivate', user.uid), {
        userId: user.uid,
        email: (user.email || 'no-email@local.invalid').slice(0, 120),
        dateOfBirth,
        ...(phone.trim() ? { phone: phone.trim().slice(0, 30) } : {}),
        ...(emergencyContactName.trim()
          ? { emergencyContactName: emergencyContactName.trim().slice(0, 80) }
          : {}),
        ...(emergencyContactPhone.trim()
          ? { emergencyContactPhone: emergencyContactPhone.trim().slice(0, 30) }
          : {}),
        updatedAt: serverTimestamp(),
      });
      if (phone.trim() && /^[0-9+\s\-()]{7,30}$/.test(phone.trim())) {
        batch.set(doc(db, 'contactCards', user.uid), {
          userId: user.uid,
          phone: phone.trim().slice(0, 30),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setSaving(false);
      onComplete(cleanProfile);
    } catch (err) {
      setSaving(false);
      setError('Could not save your profile. Please verify your entries and try again.');
      handleFirestoreError(err, OperationType.WRITE, `profiles/${user.uid}`);
    }
  };

  const activePreviewUrl = customPhotoUrl.trim() || primaryPhotoUrl;

  return (
    <div className="min-h-screen bg-[#F0F2F5] text-[#050505]">
      <header className="border-b border-[#E4E6EB] bg-white shadow-xs">
        <div className="max-w-4xl mx-auto px-6 h-16 flex items-center justify-between">
          <span className="font-display text-2xl font-extrabold tracking-tight text-[#1877F2]">
            gusii meet
          </span>
          <button
            onClick={onSignOut}
            className="text-sm font-semibold text-[#65676B] hover:text-[#050505] cursor-pointer"
          >
            Sign out
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-6 py-10">
        <div className="mb-8">
          <p className="text-xs font-mono font-semibold text-[#1877F2] mb-2 tabular-nums">
            Step {step} of 3
          </p>
          <h1 className="font-display text-3xl font-bold text-[#050505] tracking-tight mb-2">
            {step === 1 && 'Confirm your age & location'}
            {step === 2 && 'Feature your pet in your primary portrait'}
            {step === 3 && 'Private safety contact & final review'}
          </h1>
          <p className="text-sm text-[#65676B]">
            {step === 1 && 'Your exact birth date stays private. Only your confirmed age (18+) appears on your profile.'}
            {step === 2 && 'Both women and men showcase their pets prominently in their primary profile photo.'}
            {step === 3 && 'Private contact details are strictly hidden from discovery and visible only to you and admin reviewers.'}
          </p>

          <div className="flex items-center gap-2 mt-6">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className={`h-1.5 flex-1 rounded-full transition-colors ${
                  n <= step ? 'bg-[#1877F2]' : 'bg-[#E4E6EB]'
                }`}
              />
            ))}
          </div>
        </div>

        <div className="bg-white border border-[#E4E6EB] rounded-2xl p-6 sm:p-8 shadow-xs">
          {step === 1 && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Display name</label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={60}
                    placeholder="e.g., Maya Chen"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">
                    Date of birth (18+ required)
                  </label>
                  <input
                    type="date"
                    value={dateOfBirth}
                    onChange={(e) => setDateOfBirth(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2] tabular-nums"
                  />
                  {computedAge !== null && (
                    <p className={`text-xs font-medium mt-1 ${computedAge >= 18 ? 'text-[#1877F2]' : 'text-[#E41E3F]'}`}>
                      {computedAge >= 18 ? `Confirmed age: ${computedAge}` : `Under 18 (${computedAge}) — cannot register`}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">I am a</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value as Gender)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  >
                    <option value="woman">Woman</option>
                    <option value="man">Man</option>
                    <option value="non-binary">Non-binary</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Looking to meet</label>
                  <select
                    value={lookingFor}
                    onChange={(e) => setLookingFor(e.target.value as LookingFor)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="women">Women</option>
                    <option value="men">Men</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">City</label>
                  <input
                    type="text"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    maxLength={80}
                    placeholder="e.g., Kisii, Kenya"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Neighborhood (optional)</label>
                  <input
                    type="text"
                    value={neighborhood}
                    onChange={(e) => setNeighborhood(e.target.value)}
                    maxLength={80}
                    placeholder="e.g., Milimani"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Preferred playdate times</label>
                  <input
                    type="text"
                    value={preferredTimes}
                    onChange={(e) => setPreferredTimes(e.target.value)}
                    maxLength={100}
                    placeholder="e.g., Sat & Sun mornings"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Favorite park / cafe spot</label>
                  <input
                    type="text"
                    value={favoriteSpot}
                    onChange={(e) => setFavoriteSpot(e.target.value)}
                    maxLength={100}
                    placeholder="e.g., Milimani Garden Cafe · Kisii"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold mb-1.5">About you</label>
                <textarea
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={500}
                  placeholder="Share what kind of walks, cafes, and connection you're hoping to find..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2] resize-none"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#F0F2F5] border border-[#E4E6EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={ageConfirmed}
                  onChange={(e) => setAgeConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#1877F2]"
                />
                <span className="text-sm text-[#050505]">
                  I confirm that my date of birth is accurate and I am 18 years of age or older.
                </span>
              </label>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
                <div className="md:col-span-5">
                  <p className="text-sm font-semibold mb-2">Primary photo preview</p>
                  <div className="aspect-[3/4] rounded-xl overflow-hidden border border-[#E4E6EB] bg-[#F0F2F5]">
                    <SafeImage
                      src={activePreviewUrl}
                      alt="Primary profile photo preview with pet"
                      className="w-full h-full object-cover"
                      fallbackLabel={petName || 'Owner & Pet'}
                    />
                  </div>
                </div>

                <div className="md:col-span-7 space-y-4">
                  <GalleryMediaPicker
                    uid={user.uid}
                    folder="profiles"
                    mode="photo"
                    value={{ url: customPhotoUrl.trim() || primaryPhotoUrl, mediaType: 'photo' }}
                    onChange={(next) => {
                      if (next?.url) {
                        setPrimaryPhotoUrl(next.url);
                        setCustomPhotoUrl('');
                        const matchedPreset = PRESET_PORTRAITS.find((p) => p.url === next.url);
                        if (matchedPreset) setPetSpecies(matchedPreset.species);
                      }
                    }}
                    compact
                    showPresets
                    uploadingStateChange={setUploadingPhoto}
                    label="Upload a fresh photo from your gallery or camera"
                  />

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold mb-1">Pet name</label>
                      <input
                        type="text"
                        value={petName}
                        onChange={(e) => setPetName(e.target.value)}
                        maxLength={50}
                        placeholder="e.g., Biscuit"
                        className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold mb-1">Species</label>
                      <select
                        value={petSpecies}
                        onChange={(e) => setPetSpecies(e.target.value as PetSpecies)}
                        className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                      >
                        <option value="dog">Dog</option>
                        <option value="cat">Cat</option>
                        <option value="rabbit">Rabbit</option>
                        <option value="bird">Bird</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-sm font-semibold mb-1">Breed</label>
                      <input
                        type="text"
                        value={petBreed}
                        onChange={(e) => setPetBreed(e.target.value)}
                        maxLength={80}
                        placeholder="e.g., Golden Retriever"
                        className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                      />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold mb-1">Pet age</label>
                      <input
                        type="text"
                        value={petAge}
                        onChange={(e) => setPetAge(e.target.value)}
                        maxLength={30}
                        placeholder="e.g., 3 years"
                        className="w-full px-3 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <p className="text-sm font-semibold mb-2">
                  Pet personality ({petPersonality.length}/6 selected)
                </p>
                <div className="flex flex-wrap gap-2">
                  {PET_TRAIT_OPTIONS.map((trait) => {
                    const selected = petPersonality.includes(trait);
                    return (
                      <button
                        type="button"
                        key={trait}
                        onClick={() => toggleTrait(trait)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#1877F2] text-white border-[#1877F2]'
                            : 'bg-[#F0F2F5] text-[#65676B] border-[#E4E6EB] hover:border-[#1877F2]/50 hover:text-[#050505]'
                        }`}
                      >
                        {trait}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold mb-1.5">Pet personality note (optional)</label>
                <textarea
                  rows={2}
                  value={petBio}
                  onChange={(e) => setPetBio(e.target.value)}
                  maxLength={400}
                  placeholder="How does your pet behave around new people and other animals?"
                  className="w-full px-3.5 py-2 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2] resize-none"
                />
              </div>

              <label className="flex items-center gap-3 text-sm text-[#050505] cursor-pointer">
                <input
                  type="checkbox"
                  checked={petVaccinated}
                  onChange={(e) => setPetVaccinated(e.target.checked)}
                  className="w-4 h-4 accent-[#1877F2]"
                />
                <span>My pet is up to date on core vaccinations</span>
              </label>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-5">
              <div className="flex items-start gap-3 p-4 rounded-xl bg-[#E7F3FF] border border-[#1877F2]/20">
                <ShieldCheck className="w-5 h-5 text-[#1877F2] shrink-0 mt-0.5" />
                <div className="text-sm">
                  <p className="font-bold text-[#050505] mb-0.5">
                    Mandatory security verification comes next
                  </p>
                  <p className="text-[#65676B]">
                    After finishing your profile, both women and men can submit identity verification for admin approval directly from the Profile tab.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Phone number (hidden until paid)</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    maxLength={30}
                    placeholder="+254 712 345 678"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                  <p className="text-[11px] text-[#65676B] mt-1">
                    Hidden on your profile — revealed only after a member pays KSh 100 (24h pass).
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-semibold mb-1.5">Emergency contact name (optional)</label>
                  <input
                    type="text"
                    value={emergencyContactName}
                    onChange={(e) => setEmergencyContactName(e.target.value)}
                    maxLength={80}
                    placeholder="Trusted friend or family"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                  />
                </div>
              </div>

              <div className="sm:w-1/2 sm:pr-2">
                <label className="block text-sm font-semibold mb-1.5">Emergency contact phone (optional)</label>
                <input
                  type="tel"
                  value={emergencyContactPhone}
                  onChange={(e) => setEmergencyContactPhone(e.target.value)}
                  maxLength={30}
                  placeholder="+254 700 000 000"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F0F2F5] border border-[#E4E6EB] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#1877F2]/30 focus:border-[#1877F2]"
                />
              </div>

              <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#F0F2F5] border border-[#E4E6EB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={photoPromise}
                  onChange={(e) => setPhotoPromise(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#1877F2]"
                />
                <span className="text-sm text-[#050505]">
                  I confirm that my primary photo prominently features my pet alongside me and agrees with Gusii Meet community safety standards.
                </span>
              </label>

              <div className="pt-4 border-t border-[#E4E6EB] flex items-center gap-4 text-sm text-[#65676B]">
                <PawPrint className="w-4 h-4 text-[#1877F2] shrink-0" />
                <span>
                  Ready as <strong className="text-[#050505]">{displayName}</strong> ({computedAge}) with{' '}
                  <strong className="text-[#050505]">{petName}</strong> ({petBreed}) · {city}
                </span>
              </div>
            </div>
          )}

          {error && (
            <p className="mt-5 text-xs text-[#E41E3F] bg-[#E41E3F]/8 rounded-lg px-3.5 py-2.5">
              {error}
            </p>
          )}

          <div className="mt-8 pt-5 border-t border-[#E4E6EB] flex items-center justify-between">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s - 1) as 1 | 2 | 3)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-[#65676B] hover:text-[#050505] cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Back
              </button>
            ) : (
              <div />
            )}

            {step < 3 ? (
              <button
                type="button"
                disabled={uploadingPhoto}
                onClick={() => {
                  if (step === 1 && validateStep1()) setStep(2);
                  if (step === 2 && validateStep2()) setStep(3);
                }}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#1877F2] text-white text-sm font-semibold hover:bg-[#166FE5] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {uploadingPhoto ? 'Uploading photo...' : 'Continue'}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                disabled={saving}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#1877F2] text-white text-sm font-semibold hover:bg-[#166FE5] disabled:opacity-60 transition-colors cursor-pointer"
              >
                {saving ? 'Creating profile...' : 'Complete profile'}
                <Check className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
