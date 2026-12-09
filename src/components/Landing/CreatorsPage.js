import React, { useEffect } from 'react';
import LandingNavbar from './LandingNavbar';
import Footer from '../Layout/Footer';

// Creators page — being redesigned. The old hero, category filters and the
// "All Creators" grid were removed; new sections go inside <main>.
const CreatorsPage = () => {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="min-h-screen bg-white flex flex-col">
      <LandingNavbar />

      {/* pt clears the fixed navbar */}
      <main className="flex-1 bg-gradient-to-b from-primary-50 to-white pt-24 sm:pt-28 min-h-[60vh]">
      </main>

      <Footer />
    </div>
  );
};

export default CreatorsPage;
