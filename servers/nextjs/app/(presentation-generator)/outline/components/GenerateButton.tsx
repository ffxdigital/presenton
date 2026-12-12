import React from "react";
import { Button } from "@/components/ui/button";
import { LoadingState } from "../types/index";
import { ChevronRight } from "lucide-react";
import { getGenerateButtonLabel } from "../utils/generateButtonLabel";

interface GenerateButtonProps {
  loadingState: LoadingState;
  streamState: { isStreaming: boolean; isLoading: boolean };
  selectedTemplateId: string | null;
  slideCount?: number;
  onSubmit: () => void;
}

const GenerateButton: React.FC<GenerateButtonProps> = ({
  loadingState,
  streamState,
  selectedTemplateId,
  slideCount = 0,
  onSubmit,
}) => {
  const isDisabled =
    loadingState.isLoading ||
    streamState.isLoading ||
    streamState.isStreaming ||
    !selectedTemplateId;

  const buttonText = getGenerateButtonLabel({
    loadingMessage: loadingState.isLoading ? loadingState.message : undefined,
    isLoading: streamState.isLoading,
    isStreaming: streamState.isStreaming,
    hasTemplate: Boolean(selectedTemplateId),
    slideCount,
  });

  return (
    <Button
      disabled={isDisabled}
      onClick={() => {
        onSubmit();
      }}
      className="motion-press group flex h-[48px] w-fit items-center gap-1 rounded-[58px] bg-[#0078D4] px-6 py-3 font-syne text-base font-semibold tracking-[-0.16px] text-white shadow-[0_8px_24px_rgba(0,120,212,0.35)] hover:bg-[#0064B0] focus-visible:ring-2 focus-visible:ring-[#0078D4] focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-[#7FB8E6] disabled:opacity-100 disabled:shadow-none"
    >
      {buttonText}
      <ChevronRight
        aria-hidden="true"
        strokeWidth={1.7}
        className="motion-arrow h-[18px] w-[18px]"
      />
    </Button>
  );
};

export default GenerateButton;
