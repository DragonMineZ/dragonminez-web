import React from 'react';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    variant?: ButtonVariant;
    size?: ButtonSize;
    className?: string;
    children: React.ReactNode;
}

export function Button({
    variant = 'primary',
    size = 'md',
    className = '',
    children,
    ...props
}: ButtonProps) {

    const baseStyles = "inline-flex items-center justify-center font-semibold rounded-xl transition-[background-color,border-color,color,opacity,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";

    const variants = {
        primary: "bg-foreground text-background hover:opacity-90 active:scale-[0.98]",
        secondary: "bg-surface-elevated text-foreground hover:bg-surface border border-glass hover:border-glass-strong",
        danger: "bg-error/10 text-error hover:bg-error/20 border border-error/20",
        ghost: "bg-transparent text-muted hover:text-foreground hover:bg-glass",
        outline: "bg-transparent border border-glass text-foreground hover:bg-glass",
    };
    
    const sizes = {
        sm: "text-xs px-3 py-1.5",
        md: "text-sm px-6 py-2.5",
        lg: "text-base px-8 py-3",
        icon: "p-2 w-9 h-9",
    };

    const combinedStyles = `${baseStyles} ${variants[variant]} ${sizes[size]} ${className}`;

    return (
        <button className={combinedStyles} {...props}>
            {children}
        </button>
    );
}

export default Button;
