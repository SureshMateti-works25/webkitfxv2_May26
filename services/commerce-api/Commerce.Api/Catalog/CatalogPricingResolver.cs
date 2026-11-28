using Commerce.Api.Entities;

namespace Commerce.Api.Catalog;

/// <summary>Computes authoritative unit prices from persisted product/SKU/offer records rather than trusting client prices.</summary>
public static class CatalogPricingResolver
{
    public static (long UnitPriceMinor, string Currency) ResolveAuthoritativePrice(Product product, Sku? sku)
    {
        var pricing = CommercePricingCardReader.ReadCard(product.CommerceJson);
        var baseMinor = sku?.ListPriceMinor ?? product.MinPriceMinor;
        var offerMinor = CommercePricingCardReader.ResolveOfferPriceMinorForCard(pricing, baseMinor);

        long unitMinor;
        if (offerMinor.HasValue && offerMinor.Value >= 0)
        {
            unitMinor = offerMinor.Value;
        }
        else if (baseMinor.HasValue && baseMinor.Value >= 0)
        {
            unitMinor = baseMinor.Value;
        }
        else
        {
            unitMinor = 0;
        }

        var currency = string.IsNullOrWhiteSpace(product.Currency)
            ? "INR"
            : product.Currency.Trim().ToUpperInvariant();
        return (unitMinor, currency);
    }
}
