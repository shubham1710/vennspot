import { Copy, Share2 } from 'lucide-react'
import { Button } from './ui/button'
import { CopyButton } from './ui/copy-button'

interface ResultsActionsProps {
  shareUrl: string
  whatsappText: string
}

export function ResultsActions({ shareUrl, whatsappText }: ResultsActionsProps) {
  const canNativeShare = typeof navigator !== 'undefined' && Boolean(navigator.share)

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
      {canNativeShare && (
        <Button
          size="sm"
          variant="default"
          disabled={!whatsappText}
          onClick={() => {
            navigator
              .share({ title: 'VennSpot picks', text: whatsappText, url: shareUrl })
              .catch(() => undefined)
          }}
        >
          <Share2 className="h-3.5 w-3.5" /> Share picks
        </Button>
      )}
      <CopyButton
        value={whatsappText}
        label="Copy for WhatsApp"
        copiedLabel="Copied for WhatsApp"
        icon={Share2}
        variant="outline"
        size="sm"
        disabled={!whatsappText}
      />
      <CopyButton
        value={shareUrl}
        label="Copy link"
        copiedLabel="Link copied"
        icon={Copy}
        variant="ghost"
        size="sm"
        disabled={!shareUrl}
      />
    </div>
  )
}
