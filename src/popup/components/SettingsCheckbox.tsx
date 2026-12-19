import { useStorage } from '@plasmohq/storage/hook';
import { Lock } from 'lucide-react';
import type { ReactElement, SVGProps } from 'react';
import { toast } from 'sonner';
import { cn } from '~lib/utils';
import { MaterialSymbolsHelpOutline } from '~popup/components/Icons';
import { Badge } from '~popup/ui/badge';
import { Checkbox } from '~popup/ui/checkbox';
import { Label } from '~popup/ui/label';
import { SettingsTooltip } from './SettingsTooltip';

type CheckboxProps = {
	id: string;
	text: string;
	icon?: ReactElement<SVGProps<SVGSVGElement>>;
	tooltipText?: string;
	disabled?: boolean;
	isNew?: boolean;
	isPro?: boolean;
	/** Only used together with isPro: when false, the setting is locked */
	hasProPlan?: boolean;
};

export function MaterialSymbolsDisabledByDefaultOutline(props: SVGProps<SVGSVGElement>) {
	return (
		<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24" {...props}>
			<path
				fill="#888888"
				d="m8.4 17l3.6-3.6l3.6 3.6l1.4-1.4l-3.6-3.6L17 8.4L15.6 7L12 10.6L8.4 7L7 8.4l3.6 3.6L7 15.6zM5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v14q0 .825-.587 1.413T19 21zm0-2h14V5H5zM5 5v14z"
			></path>
		</svg>
	);
}

export const SettingsCheckbox = ({ id, text, icon, tooltipText, disabled, isNew = false, isPro = false, hasProPlan }: CheckboxProps) => {
	const locked = isPro && hasProPlan === false;
	const [checked, setChecked] = useStorage(id);
	const [highlighted, setHighlighted] = useState(false);

	const onToggle = useCallback(() => {
		setHighlighted(true);
		setTimeout(() => setHighlighted(false), 600);
		toast.info('Please refresh the website for changes to come into effect!');
	}, []);

	return (
		<div
			className={cn(
				'flex justify-between items-center align-middle gap-4 rounded-md transition-colors duration-500',
				(disabled || locked) && 'opacity-50 cursor-not-allowed',
				highlighted && 'bg-accent/20'
			)}
		>
			<div className="flex items-center gap-2">
				{icon}
				<Label htmlFor={id} className="text-balance leading-5">
					{text}
				</Label>
				{isNew && <Badge className="text-xs font-semibold text-accent">NEW</Badge>}
				{isPro && (
					<Badge variant="purple" className="text-xs font-semibold text-white">
						PRO
					</Badge>
				)}
			</div>
			<div className="flex items-center gap-2">
				{locked && (
					<SettingsTooltip text="Upgrade to Pro to use this feature.">
						<Lock className="h-5 w-5 text-muted-foreground" />
					</SettingsTooltip>
				)}
				{disabled && (
					<SettingsTooltip text="This functionality doesn't exist in the current version.">
						<MaterialSymbolsDisabledByDefaultOutline className="h-6 w-6" />
					</SettingsTooltip>
				)}
				{tooltipText && (
					<SettingsTooltip text={tooltipText}>
						<MaterialSymbolsHelpOutline className="h-6 w-6" />
					</SettingsTooltip>
				)}
				<Checkbox id={id} checked={locked ? false : (checked ?? false)} onCheckedChange={setChecked} onClick={onToggle} disabled={disabled || locked} />
			</div>
		</div>
	);
};
