'use client'
import React, { useEffect, useState, useRef } from 'react';

interface ProgressBarProps {
    duration: number;
    onComplete?: () => void;
    /** Com chave, o início da barra fica guardado na sessão: ao trocar de tela a barra continua de onde
     *  estava e nunca volta para trás (IA-1C, B3). */
    progressKey?: string;
}

const STALE_AFTER_MS = 10 * 60 * 1000;

export const progressStorageName = (key: string) => `rainha-ia:progresso:${key}`;

export const clearProgress = (key: string) => {
    try {
        sessionStorage.removeItem(progressStorageName(key));
    } catch {
        /* sem sessionStorage a barra apenas recomeça */
    }
};

const resolveStart = (key?: string): number => {
    const now = Date.now();
    if (!key) return now;
    try {
        const saved = Number(sessionStorage.getItem(progressStorageName(key)));
        if (saved && now - saved < STALE_AFTER_MS && saved <= now) return saved;
        sessionStorage.setItem(progressStorageName(key), String(now));
    } catch {
        /* sem sessionStorage a barra apenas recomeça */
    }
    return now;
};

export const ProgressBar = ({ duration, onComplete, progressKey }: ProgressBarProps) => {
    const [progress, setProgress] = useState(0);
    const progressInterval = useRef<NodeJS.Timeout | null>(null);
    const startTime = useRef<number>(0);
    useEffect(() => {
        if (startTime.current === 0) startTime.current = resolveStart(progressKey);
        const updateProgress = () => {
            const currentTime = Date.now();
            const elapsedTime = currentTime - startTime.current;
            const calculatedProgress = (elapsedTime / (duration * 1000)) * 100;

            if (calculatedProgress >= 95) {
                setProgress(95);
                if (progressInterval.current) {
                    clearInterval(progressInterval.current);
                }
                onComplete?.();
                return;
            }

            // Slow down progress after 90%
            if (calculatedProgress > 90) {
                const remainingProgress = Math.min(99 - progress, 0.1);
                setProgress(prev => prev + remainingProgress);
            } else {
                setProgress(Math.min(calculatedProgress, 90));
            }
        };

        progressInterval.current = setInterval(updateProgress, 50);

        return () => {
            if (progressInterval.current) {
                clearInterval(progressInterval.current);
            }
        };
    }, [duration, onComplete]);

    return (
        <div className="w-full space-y-2">
            <div className="flex justify-end items-center  text-sm">
                {/* <span>Processing...</span> */}
                <span className='font-manrope text-[#191919]/80 text-end font-medium text-xs'>{Math.round(progress)}%</span>
            </div>
            <div className="w-full bg-white/40 rounded-full h-2 overflow-hidden">
                <div
                    className="h-full bg-gradient-to-r from-[#0064B0] via-[#0064B0] to-[#0064B0] rounded-full animate-gradient transition-all duration-300 ease-out"
                    style={{
                        width: `${progress}%`,
                        backgroundSize: '200% 100%',
                    }}
                />
            </div>
            <style jsx>{`
                @keyframes gradient {
                    0% {
                        background-position: 0% 50%;
                    }
                    50% {
                        background-position: 100% 50%;
                    }
                    100% {
                        background-position: 0% 50%;
                    }
                }
                .animate-gradient {
                    animation: gradient 2s linear infinite;
                }
            `}</style>
        </div>
    );
}; 