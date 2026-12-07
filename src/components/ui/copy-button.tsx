import { useEffect, useRef, useState } from 'react'
import { Check, Copy, type LucideIcon } from 'lucide-react'
import { Button, type ButtonProps } from './button'

async function writeClipboard(value: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(value)
    return
  }

  // Older browsers / insecure contexts: hidden textarea + execCommand.
  const area = document.createElement('textarea')
  area.value = value
  area.setAttribute('readonly', '')
  area.style.position = 'fixed'
  area.style.top = '-1000px'
  document.body.appendChild(area)
  area.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(area)
  if (!copied) throw new Error('Copy is blocked in this browser.')
}

interface CopyButtonProps {
  value: string
  label: string
  copiedLabel: string
  icon?: LucideIcon
  variant?: ButtonProps['variant']
  size?: ButtonProps['size']
  disabled?: boolean
  className?: string
}

export function CopyButton({
  value,
  label,
  copiedLabel,
  icon: Icon = Copy,
  variant = 'outline',
  size = 'sm',
  disabled,
  className,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const copy = async () => {
    try {
      await writeClipboard(value)
      setFailed(false)
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
      setFailed(true)
    }
  }

  return (
    <>
      <Button
        variant={variant}
        size={size}
        className={className}
        disabled={disabled || !value}
        onClick={copy}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}
        {copied ? copiedLabel : label}
      </Button>
      {failed && (
        <span className="text-[11px] text-destructive">Clipboard blocked by the browser.</span>
      )}
    </>
  )
}
