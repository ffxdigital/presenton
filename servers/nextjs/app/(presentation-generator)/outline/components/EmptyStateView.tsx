import React from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import Wrapper from "@/components/Wrapper";
import { FileText, Plus, ArrowRight } from "lucide-react";

const EmptyStateView: React.FC = () => {
    const router = useRouter();

    return (
        <Wrapper className="bg-white">
            <div className="max-w-[800px] h-[calc(100vh-72px)] font-syne flex justify-center items-center mx-auto px-4 sm:px-6 pb-6">
                <div className="text-center space-y-8">
                    {/* Icon */}
                    <div className="flex justify-center">
                        <div className="relative">
                            <div className="w-24 h-24 bg-gradient-to-br from-[#E6F3FB] to-[#E6F3FB] rounded-full flex items-center justify-center">
                                <FileText className="w-12 h-12 text-[#0078D4]" />
                            </div>
                            <div className="absolute -top-2 -right-2 w-8 h-8 bg-red-100 rounded-full flex items-center justify-center">
                                <Plus className="w-4 h-4 text-red-600" />
                            </div>
                        </div>
                    </div>

                    {/* Content */}
                    <div className="space-y-4">
                        <h1 className="font-display text-[28px] font-bold tracking-[-0.02em] text-[#0E1116] sm:text-[36px]">
                            Apresentação não encontrada
                        </h1>
                        <p className="text-lg text-[#56606E] max-w-md mx-auto leading-relaxed">
                            Parece que a apresentação que você procura não foi encontrada.
                            Vamos criar uma apresentação nova!
                        </p>
                    </div>

                    {/* Action Button */}
                    <div className="pt-4">
                        <Button
                            onClick={() => router.push("/upload")}
                            size="lg"
                            className="group"
                        >
                            <Plus className="w-5 h-5 mr-2" />
                            Criar nova apresentação
                            <ArrowRight className="w-5 h-5 ml-2 group-hover:translate-x-1 transition-transform duration-200" />
                        </Button>
                    </div>

                </div>
            </div>
        </Wrapper>
    );
};

export default EmptyStateView; 