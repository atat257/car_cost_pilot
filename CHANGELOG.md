# Changelog

## 1.1.0

Updating changes the database. Your data is migrated automatically, but please create a Home Assistant backup before you update.

### New

- New cost category "Tuning/Retrofits" with subcategories
- Cost breakdown by subcategory in the vehicle view and in the vehicle comparison
- Costs by category in the comparison per distance, month or year
- Subtotal in the cost list when you filter or search
- Odometer reading at sale or return of a vehicle (optional)
- Average fuel or electricity price below the price chart
- Several materials per entry, separated by commas, suggested and shown one by one
- Settings for the start page on your phone and the sort order of the service record

### Changed

- The vehicle view shows the total energy used; the agreed mileage has moved to the vehicle data
- "Distance since takeover" is hidden for vehicles taken over nearly new, and vehicle tiles are more compact
- Selection lists are sorted alphabetically and can no longer be reordered by hand
- Number fields show thousands separators
- Time axes in charts have tick marks
- Retrofits now belong to the new category and are no longer a default subcategory of maintenance and repair

### Fixed

- Material of imported cost entries can now be seen and edited
- Trip computer fields on the phone are wide enough for their values
- A vehicle you have opened stays selected in the energy and cost views
- Columns of the rule tables are aligned
