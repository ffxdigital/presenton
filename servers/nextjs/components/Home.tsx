"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSelector } from "react-redux";
import { RootState } from "@/store/store";
import OnBoardingSlidebar from "./OnBoarding/OnBoardingSlidebar";
import OnBoardingHeader from "./OnBoarding/OnBoardingHeader";
import PresentonMode from "./OnBoarding/PresentonMode";
import FinalStep from "./OnBoarding/FinalStep";

export default function Home() {
  const router = useRouter();
  const [step, setStep] = useState<number>(2)
  const [providerStep, setProviderStep] = useState<number>(1)
  const config = useSelector((state: RootState) => state.userConfig);

  const isAdmin = config.role === "admin";

  useEffect(() => {
    if (!isAdmin) {
      router.push("/upload");
    }
  }, [isAdmin, router]);

  if (!isAdmin) {
    return null;
  }

  return (

    <div className="flex min-h-screen relative">
      <OnBoardingSlidebar step={step} />
      <main className="relative z-10 mx-auto w-full min-w-0 max-w-[1440px] px-5 lg:pl-20 lg:pr-8">
        <img src="/Logo.png" alt="Logo da Rainha do PPT" className="mt-6 w-[128px] lg:hidden" />

        <OnBoardingHeader currentStep={step} providerStep={providerStep} setStep={setStep} setProviderStep={setProviderStep} />
        {step === 2 && <PresentonMode providerStep={providerStep} setStep={setStep} setProviderStep={setProviderStep} />}
        {step === 3 && <FinalStep />}
      </main>
    </div>
  );
}
