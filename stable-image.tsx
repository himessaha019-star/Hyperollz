'use client'

import type { ImgHTMLAttributes } from 'react'

type StableImageProps = ImgHTMLAttributes<HTMLImageElement> & { src: string }

export function StableImage({ src, className, ...props }: StableImageProps) {
  return <img
    {...props}
    key={src}
    src={src || undefined}
    className={className}
    loading="eager"
    decoding="sync"
  />
}
