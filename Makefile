.PHONY: setup run test docker
setup:
	pip install -r requirements-dev.txt
	python backend/scripts/fetch_model.py
run:
	cd backend && python -m trotline
test:
	python -m pytest backend/tests -q
	node --test frontend/tests/gesture.test.mjs
docker:
	docker build -t trotline .
	docker run --rm -p 8000:8000 trotline
