-- name: pornstar_names
-- description: Pornstar names in ascending order based on the "Name" column from the "Performers" table.
SELECT "Name"
FROM public."Performers"
WHERE "Category" = 'Pornstar'
ORDER BY "Name" ASC;


-- name: of_model_names
-- description: OF Model names in ascending order based on the "Name" column from the "Performers" table.
SELECT "Name"
FROM public."Performers"
WHERE "Category" = 'OF Model'
ORDER BY "Name" ASC;


-- name: celeb_names
-- description: Celeb names in ascending order based on the "Name" column from the "Performers" table.
SELECT "Name"
FROM public."Performers"
WHERE "Category" = 'Celebrity'
ORDER BY "Name" ASC;