import { useStorage } from '@plasmohq/storage/hook';
import { ICON_CSBLUEGEM, ICON_CSFLOAT_FULL } from '~lib/util/globals';
import {
	CSFloatSellSymbol,
	IcOutlineDiscount,
	IcRoundAccessTime,
	MaterialSymbolsAreaChartOutlineRounded,
	MaterialSymbolsAvgTimeOutlineRounded,
	MaterialSymbolsImageOutlineRounded,
	MaterialSymbolsTravelExplore,
	MaterialSymbolsUpdate,
	MdiShoppingSearchOutline,
	MdiSteam,
	PhSticker,
	StreamlineDiscountPercentCoupon,
} from '~popup/components/Icons';
import { MarketLogoFull } from '~popup/components/MarketLogoFull';
import { SettingsActionButtons } from '~popup/components/SettingsActionButtons';
import { SettingsCard } from '~popup/components/SettingsCard';
import { SettingsCheckbox } from '~popup/components/SettingsCheckbox';
import { SettingsColorPicker } from '~popup/components/SettingsColorPicker';
import { SettingsEnable } from '~popup/components/SettingsEnable';
import { SettingsInputNumber } from '~popup/components/SettingsInput';
import { SettingsSelect } from '~popup/components/SettingsSelect';
import { SettingsSource } from '~popup/components/SettingsSource';
import { TabTemplate } from './TabTemplate';

interface CSFloatSettingsProps {
	hasProPlan: boolean;
}

export const CSFloatSettings = ({ hasProPlan }: CSFloatSettingsProps) => {
	const [checked] = useStorage<boolean>('csf-enable');
	const [priceGraph] = useStorage<boolean>('csf-pricegraph');

	return (
		<TabTemplate value="csfloat" checked={checked}>
			<MarketLogoFull icon={ICON_CSFLOAT_FULL} link="https://csfloat.com" />
			<SettingsEnable id="csf-enable" />
			<div className="">
				<div className="pt-4 pb-2">
					<p className="text-base font-semibold leading-none tracking-tight uppercase">Features</p>
				</div>
				<div className="flex flex-col gap-1">
					<SettingsCard>
						<SettingsCheckbox id="csf-autorefresh" text="Auto-Refresh" icon={<MaterialSymbolsUpdate className="h-6 w-6" />} />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-stickerprices"
							text="Sticker Prices"
							icon={<PhSticker className="h-6 w-6" />}
							tooltipText="Show BetterFloat's sticker percentage in CSFloat's sticker badges. Disable to use CSFloat's native sticker percentage instead."
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-csbluegem"
							text="Blue Gem Enhancements"
							icon={<img className="h-6 w-6" src={ICON_CSBLUEGEM} />}
							tooltipText="Adds past sales to case hardened skins."
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox id="csf-marketcomparison" text="Market Comparison" icon={<MdiShoppingSearchOutline className="h-6 w-6 text-[#888888]" />} />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-pricegraph"
							text="Price Graph"
							icon={<MaterialSymbolsAreaChartOutlineRounded className="h-6 w-6 text-[#888888]" />}
							tooltipText="Adds a Price Graph tab next to CSFloat's Sales Graph with the item's listing price history from cs2.sh, and a 7-day price trend to the market comparison popover."
							isNew
						/>
						{priceGraph && (
							// Sub-setting of Price Graph: indented under its label with a guide line, shown only while Price Graph is on.
							<div className="ml-3 border-l-2 border-muted pl-4.5">
								<SettingsSelect
									id="csf-pricegraphdefault"
									text="Default Tab"
									options={['Sales Graph', 'Price Graph', 'Last Opened']}
									tooltipText="Which graph tab an item dialog opens on. 'Last Opened' remembers whether you last used CSFloat's tabs or the Price Graph."
								/>
							</div>
						)}
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-sellpricing"
							text="Sell Pricing"
							icon={<CSFloatSellSymbol className="h-6 w-6" />}
							tooltipText="https://docs.betterfloat.com/tutorials/csfloat-sell-pricing"
						/>
					</SettingsCard>
				</div>
			</div>
			<div className="">
				<div className="pt-4 pb-2">
					<p className="text-base font-bold leading-none tracking-tight uppercase">Prices</p>
				</div>
				<div className="flex flex-col gap-1">
					<SettingsSource prefix="csf" />
					<SettingsCard>
						<SettingsCheckbox id="csf-steamlink" text="Link to Steam Market Page" icon={<MdiSteam className="h-6 w-6" />} />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox id="csf-floatappraiser" text="Show FloatAppraiser" icon={<MaterialSymbolsTravelExplore className="h-6 w-6" />} />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-buffdifference"
							text="Show Price Difference"
							tooltipText="Recalculates and replaces the original discount tag according to the item's reference price in absolute units."
							icon={<IcOutlineDiscount className="h-6 w-6" />}
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-buffdifferencepercent"
							text="Show Price Percentage Difference"
							tooltipText="Requires 'Show Buff Price Difference' to be activated. Display the ratio of an item's reference price to the market price in percentage. Price equality equates to 100%."
							icon={<StreamlineDiscountPercentCoupon className="h-6 w-6" />}
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-sellerstatistics"
							text="Show Seller Statistics"
							tooltipText="Display the total number of trades and the success rate of a seller in the item card. Mutually exclusive with 'Remove Preview Clustering'."
							icon={<MaterialSymbolsAreaChartOutlineRounded className="h-6 w-6 text-[#888888]" />}
							isNew
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-buyorderpercentage"
							text="Show Buy Order Percentage"
							tooltipText="Same as 'Show Price Percentage Difference' but for buy orders."
							icon={<StreamlineDiscountPercentCoupon className="h-6 w-6" />}
						/>
					</SettingsCard>
				</div>
			</div>
			<div className="mb-2">
				<div className="pt-4 pb-2">
					<p className="text-base font-bold leading-none tracking-tight uppercase">Listings</p>
				</div>
				<div className="flex flex-col gap-1">
					<SettingsActionButtons id="csf-actions" isPro={hasProPlan} />
					<SettingsCard>
						<SettingsCheckbox
							id="csf-showingamess"
							text="Show In-Game Pictures"
							icon={<MaterialSymbolsImageOutlineRounded className="h-6 w-6" />}
							tooltipText="Show in-game screenshots instead of the default preview image. Be careful: this uses a lot of additional bandwith and memory. If your site loads slowly, keep this option turned off."
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox id="csf-listingage" text="Show Listing Age" icon={<IcRoundAccessTime className="h-6 w-6" />} />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-floatcoloring"
							text="Low/High Float Coloring"
							tooltipText="Low and high floats in respect to each condition will get colored. 0.000X and 0.999X floats get the most prominent coloring."
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox id="csf-showbargainprice" text="Show Minimum Bargain Price" />
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-removeclustering"
							text="Remove Preview Clustering"
							tooltipText="When enabled, this removes irrelevant data such as the seller's online status or the 'key'-symbol. Generally leads to a cleaner experience for experienced users and smaller item cards."
						/>
					</SettingsCard>
				</div>
			</div>
			<div className="mb-2">
				<div className="pt-4 pb-2">
					<p className="text-base font-bold leading-none tracking-tight uppercase">MISC</p>
				</div>
				<div className="flex flex-col gap-1">
					<SettingsCard>
						<SettingsSelect
							id="csf-refreshinterval"
							text="Auto-Refresh Interval"
							options={['30s', '60s', '2min', '5min']}
							icon={<MaterialSymbolsAvgTimeOutlineRounded className="h-6 w-6" />}
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsCheckbox
							id="csf-quickmenu"
							text="Show Quick Menu"
							tooltipText="Shows a menu for quick access in the top toolbar. Contains similar elements to the menu accessible through a click on the user avatar."
						/>
					</SettingsCard>
					<SettingsCard>
						<SettingsInputNumber
							id="csf-profitpercentage"
							text="Profit Percentage"
							tooltipText="Adjust the percentage which determines the color of the price difference tag (default: 100%)."
							defaultValue="100"
							isPro
							hasProPlan={hasProPlan}
						/>
					</SettingsCard>
					<SettingsColorPicker prefix="csf" />
				</div>
			</div>
		</TabTemplate>
	);
};
