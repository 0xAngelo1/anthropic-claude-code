import React, { useState, useEffect } from 'react';
import Layout from './components/Layout';
import Step1Connect from './components/Step1Connect';
import Step2Analysis from './components/Step2Analysis';
import Step3Content, { SurveyPreferences } from './components/Step3Content';
import Step3Rates from './components/Step3Rates';
import Step3bBranding from './components/Step3bBranding';
import Step4MediaKit from './components/Step4MediaKit';
import { Step, CreatorData, RateCard, BrandProfile, PlatformRateCard, RateFormat, RatePackage } from './types';
import { MOCK_CREATOR_DATA, MOCK_RATE_CARD } from './services/mockData';

const STORAGE_KEY = 'vetch_session_state';

interface SessionState {
  currentStep: Step;
  creatorData: CreatorData | null;
  rateCard: RateCard | null;
  brandProfile: BrandProfile | null;
}

const App: React.FC = () => {
  const [darkMode, setDarkMode] = useState(false);

  // State initialization with persistence check
  const [currentStep, setCurrentStep] = useState<Step>(Step.CONNECT);
  const [creatorData, setCreatorData] = useState<CreatorData | null>(null);
  const [rateCard, setRateCard] = useState<RateCard | null>(null);
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null);
  const [isInitialized, setIsInitialized] = useState(false);

  // Initialize theme
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Load state from session storage on mount
  useEffect(() => {
    const savedState = sessionStorage.getItem(STORAGE_KEY);
    if (savedState) {
      try {
        const parsed: SessionState = JSON.parse(savedState);
        setCurrentStep(parsed.currentStep);
        setCreatorData(parsed.creatorData);
        setRateCard(parsed.rateCard);
        setBrandProfile(parsed.brandProfile);
      } catch (e) {
        console.error("Failed to restore session", e);
      }
    }

    // Check for shared URL state (overrides session storage)
    const params = new URLSearchParams(window.location.search);
    const sharedState = params.get('s');

    if (sharedState) {
      try {
        const json = decodeURIComponent(escape(atob(sharedState)));
        const parsed = JSON.parse(json);

        if (parsed.data && parsed.rateCard) {
          setCreatorData(parsed.data);
          setRateCard(parsed.rateCard);
          setBrandProfile(parsed.brandProfile || null);
          setCurrentStep(Step.MEDIA_KIT);
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch (e) {
        console.error("Failed to parse shared link", e);
      }
    }

    setIsInitialized(true);
  }, []);

  // Save state to session storage whenever it changes
  useEffect(() => {
    if (!isInitialized) return;

    const stateToSave: SessionState = {
      currentStep,
      creatorData,
      rateCard,
      brandProfile
    };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave));
  }, [currentStep, creatorData, rateCard, brandProfile, isInitialized]);

  const toggleTheme = () => setDarkMode(!darkMode);

  const handleConnectComplete = (connectedIds: string[]) => {
    setTimeout(() => {
      const filteredPlatforms = MOCK_CREATOR_DATA.platforms.filter(p =>
        connectedIds.includes(p.platform.toLowerCase()) ||
        (p.platform === 'Podcast' && connectedIds.includes('podcast'))
      );

      const newCreatorData = {
        ...MOCK_CREATOR_DATA,
        platforms: filteredPlatforms
      };

      setCreatorData(newCreatorData);
      setCurrentStep(Step.ANALYSIS);
    }, 500);
  };

  const handleAnalysisComplete = () => {
    setCurrentStep(Step.CONTENT);
  };

  const handleContentComplete = (preferences: SurveyPreferences) => {
    // 1. Info Only -> Go to Branding, Clear Rate Card
    if (preferences.intent === 'info') {
      setRateCard(null);
      setCurrentStep(Step.BRANDING);
      return;
    }

    // 2. Full Kit + Manual Rates -> Generate Empty Card Structure based on Deliverables -> Go to Branding
    if (preferences.intent === 'full' && preferences.ratesMode === 'manual') {
      const manualRateCard: RateCard = {
        baseCpm: 0,
        multipliers: { engagement: 1, demographics: 1, contentQuality: 1 },
        rates: { midRoll: { min:0, max:0 }, dedicated: { min:0, max:0 }, integration: { min:0, max:0 } },
        usageRights: MOCK_RATE_CARD.usageRights,
        platformRates: Object.entries(preferences.deliverables).map(([platform, items]) => {
          const formats: RateFormat[] = items.map(item => ({
            id: item.toLowerCase().replace(/\s/g, '_'),
            name: item,
            description: 'Custom Rate',
            min: 0,
            max: 0
          }));

          const packages: RatePackage[] = [{
            id: `${platform.toLowerCase()}_manual_pkg`,
            name: 'Custom Package',
            description: 'Bundle deal',
            price: 0,
            features: items.slice(0, 3)
          }];

          return { platform, formats, packages };
        })
      };

      setRateCard(manualRateCard);
      setCurrentStep(Step.BRANDING);
      return;
    }

    // 3. Full Kit + Suggested Rates -> Load Mock/AI Rate Card -> Filter based on Deliverables -> Go to Rates Calculator
    if (preferences.intent === 'full' && preferences.ratesMode === 'suggested') {

      // Deep copy mock card to serve as base
      const suggestedCard: RateCard = JSON.parse(JSON.stringify(MOCK_RATE_CARD));

      // Update formats for each platform based on user selection in Step 3
      suggestedCard.platformRates = suggestedCard.platformRates.map(pr => {
        const selectedItems = preferences.deliverables[pr.platform] || [];

        // If no items selected, clear formats for this platform
        if (selectedItems.length === 0) {
          return { ...pr, formats: [] };
        }

        const newFormats: RateFormat[] = selectedItems.map(item => {
           // Helper to normalize strings for matching (remove special chars, lowercase)
           const normalize = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
           const normalizedItem = normalize(item);

           // Try to find matching format in the mock data
           const existing = pr.formats.find(f => {
              const normalizedFormat = normalize(f.name);
              // Check for containment either way to handle "Video" matching "TikTok Video" etc.
              return normalizedFormat.includes(normalizedItem) || normalizedItem.includes(normalizedFormat);
           });

           if (existing) return existing;

           // If not found in mock data (e.g. Custom Item), create a new estimated format
           return {
             id: item.toLowerCase().replace(/\s+/g, '_'),
             name: item,
             description: 'Estimated market rate',
             min: 500, // Reasonable default baseline
             max: 1000
           };
        });

        return {
          ...pr,
          formats: newFormats
        };
      });

      setRateCard(suggestedCard);
      setCurrentStep(Step.RATES);
      return;
    }
  };

  const handleRatesComplete = () => {
    setCurrentStep(Step.BRANDING);
  };

  const handleBrandingComplete = (profile: BrandProfile) => {
    setBrandProfile(profile);
    setCurrentStep(Step.MEDIA_KIT);
  };

  const handleBack = () => {
    // Conditional Back Navigation based on Skipped Steps
    if (currentStep === Step.BRANDING) {
      // If we are on Branding (Step 4), we normally go back to Rates (Step 3).
      // However, if we skipped Rates (Info Only or Manual Rates), we should go back to Content (Step 2).

      // Check for Info Only (null rateCard) OR Manual Rates (baseCpm === 0)
      const isRatesSkipped = !rateCard || rateCard.baseCpm === 0;

      if (isRatesSkipped) {
        setCurrentStep(Step.CONTENT);
        return;
      }
    }

    setCurrentStep((prev) => Math.max(0, prev - 1));
  };

  if (!isInitialized) return null; // Prevent flash of default state

  const renderStep = () => {
    switch (currentStep) {
      case Step.CONNECT:
        return <Step1Connect onComplete={handleConnectComplete} />;
      case Step.ANALYSIS:
        return creatorData ? <Step2Analysis data={creatorData} onContinue={handleAnalysisComplete} onBack={handleBack} /> : null;
      case Step.CONTENT:
        return creatorData ? <Step3Content data={creatorData} onContinue={handleContentComplete} onBack={handleBack} /> : null;
      case Step.RATES:
        return (creatorData && rateCard) ? <Step3Rates data={creatorData} rateCard={rateCard} onContinue={handleRatesComplete} onBack={handleBack} /> : null;
      case Step.BRANDING:
        return <Step3bBranding onContinue={handleBrandingComplete} onBack={handleBack} />;
      case Step.MEDIA_KIT:
        return creatorData ? <Step4MediaKit data={creatorData} rateCard={rateCard} brandProfile={brandProfile} onEdit={() => setCurrentStep(Step.BRANDING)} /> : null;
      default:
        return null;
    }
  };

  return (
    <Layout currentStep={currentStep} darkMode={darkMode} toggleTheme={toggleTheme}>
      {renderStep()}
    </Layout>
  );
};

export default App;
