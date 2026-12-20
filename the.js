// vim:foldmethod=marker foldmarker={{{,}}}
const files = 'abcdefgh';
const color_of_piece = piece => piece[0]; // Piece names carry their color in the first character.
const inside = (x, y) => x >= 0 && x < 8 && y >= 0 && y < 8;
const square_name_of_coords = (x, y) => files[x] + (y + 1);

function coords_of_square_name(square_name) { // {{{
   if (!/^[a-h][1-8]$/.test(square_name)) throw new Error(`Invalid square: ${square_name}`);
   return [files.indexOf(square_name[0]), Number(square_name[1]) - 1];
} // }}}

function url_from_rel_path(path) { // {{{
//
// import.meta.url is the URL of the current JavaScript module.
//
   return new URL(path, import.meta.url).href;
} // }}}

function insert_stylesheet_once() { // {{{
//
// Load the board stylesheet once, relative to this module.
//
   const css_url = url_from_rel_path('the.css');
   if (![...document.querySelectorAll('link[rel~="stylesheet"]')].some(link => link.href === css_url)) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = css_url;
      document.head.append(link);
   }
} // }}}

function load_piece_svg_into_el(piece, el) { // {{{

 // Load piece images relative to the library, not the host page.
    const image = document.createElement('img');
    image.src = url_from_rel_path(`pieces/cburnett/${piece}.svg`);
    image.alt = '';
    el.append(image);

} // }}}

export class ChessBoard { // {{{

   constructor(board_div) { // {{{

      if (!(board_div instanceof HTMLElement)) throw new Error('Expected a div element');

      insert_stylesheet_once();

      this.board_div = board_div;
      this.pieces = {};
   // Store the side to move using the same color prefix as pieces.
      this.turn = 'w';
      this.moved = new Set();
      this.enPassant = null;
      this.selected = null;
      this.destinations = [];
   // Build the permanent squares before adding pieces.
      this.createBoard();
   } // }}}

   put(piece_name, square_name) { // {{{
   // 
   // piece_name : wN, bP etc. The first letter identifies the color.
   // square_name: g7, c4 etc.
   //

      coords_of_square_name(square_name);
   // Accept only a color prefix followed by a valid piece type.
      if (typeof piece_name !== 'string' || !/^[wb][KQRBNP]$/.test(piece_name)) throw new Error(`Invalid piece: ${piece_name}`);

   // Reject accidental replacement of an existing piece.
      if (this.pieces[square_name]) throw new Error(`Square is already occupied: ${square_name}`);

      this.pieces[square_name] = piece_name;
      this.moved.clear();
      this.enPassant = null;
   // Add only the new piece and clear any previous selection.
      this.select_square(null);
      load_piece_svg_into_el(piece_name, this.squares[square_name]);
      this.update_square(square_name);
      return this;
   } // }}}

   clear() { // {{{
   // Remove the displayed pieces before clearing the position.
      this.select_square(null);
      const occupied = Object.keys(this.pieces);
      this.pieces = {};
      for (const name of occupied) {
         this.squares[name].replaceChildren();
         this.update_square(name);
      }
   // Reset the side to move along with the position.
      this.turn = 'w';
      this.moved.clear();
      this.enPassant = null;
      return this;
   } // }}}

   setup_opening_position() { // {{{
      this.clear();
   // Set up each piece with an explicit color prefix.
      for (let x = 0; x < 8; x++) {
         this.put('w' + 'RNBQKBNR'[x], square_name_of_coords(x, 0));
         this.put('wP', square_name_of_coords(x, 1));
         this.put('bP', square_name_of_coords(x, 6));
         this.put('b' + 'RNBQKBNR'[x], square_name_of_coords(x, 7));
      }
      return this;
   } // }}}

   attacked(square_name, by_color, pieces = this.pieces) { // {{{
   //
   // Check if a given square is attacked by the pieces
   // of a given color.
   // Attacks are separate from moves: pawns attack diagonally even on empty squares.
   //

      const [tx, ty] = coords_of_square_name(square_name);
      for (const [from, piece] of Object.entries(pieces)) {
         if (color_of_piece(piece) !== by_color) continue;
         const [x, y] = coords_of_square_name(from);
         const dx = tx - x;
         const dy = ty - y;

      // Interpret the type independently of the color prefix.
         const type = piece[1];

         if (type === 'P' && Math.abs(dx) === 1 && dy === (by_color === 'w' ? 1 : -1)) return true;
         if (type === 'N' && Math.abs(dx) * Math.abs(dy) === 2                       ) return true;
         if (type === 'K' && Math.max(Math.abs(dx), Math.abs(dy)) === 1              ) return true;

         const diagonal = Math.abs(dx) === Math.abs(dy) && dx !== 0;
         const straight = (dx === 0) !== (dy === 0);
         if (!((diagonal && (type === 'B' || type === 'Q')) ||
               (straight && (type === 'R' || type === 'Q')))) continue;
         const sx = Math.sign(dx);
         const sy = Math.sign(dy);
         let cx = x + sx;
         let cy = y + sy;
         while (cx !== tx || cy !== ty) {
            if (pieces[square_name_of_coords(cx, cy)]) break;
            cx += sx;
            cy += sy;
         }
         if (cx === tx && cy === ty) return true;
      }
      return false;
   } // }}}

   allowed_moves(from_square_name) { // {{{
   //
   // Return an array of legal destiations of the piece
   // on from_square_name
   //
      const [x, y] = coords_of_square_name(from_square_name);
      const piece = this.pieces[from_square_name];
      if (!piece || color_of_piece(piece) !== this.turn) return [];
      const side = color_of_piece(piece);
   // Generate moves using the explicit color and piece type.
      const opponent = side === 'w' ? 'b' : 'w';
      const type = piece[1];
      const candidates = [];
      const add = (nx, ny) => {
         if (!inside(nx, ny)) return false;
         const to = square_name_of_coords(nx, ny);
         const target = this.pieces[to];
         if (!target || (color_of_piece(target) !== side && target[1] !== 'K')) candidates.push(to);
         return !target;
      };

      if (type === 'P') {
         const step = side === 'w' ? 1 : -1;
         if (inside(x, y + step) && !this.pieces[square_name_of_coords(x, y + step)]) {
            add(x, y + step);
            if (y === (side === 'w' ? 1 : 6) && !this.pieces[square_name_of_coords(x, y + 2 * step)]) add(x, y + 2 * step);
         }
         for (const dx of [-1, 1]) {
            if (!inside(x + dx, y + step)) continue;
            const to = square_name_of_coords(x + dx, y + step);
            if ((this.pieces[to] && color_of_piece(this.pieces[to]) === opponent) || to === this.enPassant) add(x + dx, y + step);
         }
      }
      else if (type === 'N') {
         for (const [dx, dy] of [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]) add(x + dx, y + dy);
      }
      else {
         const directions = [];
         if ('RQK'.includes(type)) directions.push([1, 0], [-1, 0], [0, 1], [0, -1]);
         if ('BQK'.includes(type)) directions.push([1, 1], [1, -1], [-1, 1], [-1, -1]);
         for (const [dx, dy] of directions) {
            for (let distance = 1; distance < 8; distance++) {
               if (!add(x + dx * distance, y + dy * distance) || type === 'K') break;
            }
         }
      }

   // Castling requires an unmoved king and rook, a clear path, and safe king squares.
      const rank = side === 'w' ? 0 : 7;
      if (type === 'K' && from_square_name === square_name_of_coords(4, rank) && !this.moved.has(from_square_name) && !this.attacked(from_square_name, opponent)) {
         for (const rookX of [0, 7]) {
            const rook = square_name_of_coords(rookX, rank);
            const step = rookX === 0 ? -1 : 1;
            if (this.pieces[rook] !== side + 'R' || this.moved.has(rook)) continue;
            let clear = true;
            for (let cx = 4 + step; cx !== rookX; cx += step) {
               if (this.pieces[square_name_of_coords(cx, rank)]) clear = false;
            }
            const intermediate = square_name_of_coords(4 + step, rank);
            const through = { ...this.pieces, [intermediate]: piece };
            delete through[from_square_name];
            if (clear && !this.attacked(intermediate, opponent, through)) candidates.push(square_name_of_coords(4 + 2 * step, rank));
         }
      }

      return candidates.filter(to => {
         const next = this.positionAfter(from_square_name, to);
      // Find the king using its color-prefixed piece name.
         const king = Object.keys(next).find(name => next[name] === side + 'K');
         return !king || !this.attacked(king, opponent, next);
      });
   } // }}}

   positionAfter(from, to, promotion = 'Q') { // {{{
   // Use the chosen piece when applying a promotion.
      const next = { ...this.pieces };
      const piece = next[from];
      const [x, y] = coords_of_square_name(from);
      const [tx, ty] = coords_of_square_name(to);
      delete next[from];
   // Apply special moves using the color-prefixed piece name.
      if (piece[1] === 'P' && to === this.enPassant && x !== tx && !next[to]) delete next[square_name_of_coords(tx, y)];
      next[to] = piece;
      if (piece[1] === 'K' && Math.abs(tx - x) === 2) {
         const rookX = tx > x ? 7 : 0;
         next[square_name_of_coords(tx > x ? tx - 1 : tx + 1, y)] = next[square_name_of_coords(rookX, y)];
         delete next[square_name_of_coords(rookX, y)];
      }
      if ((piece === 'wP' && ty === 7) || (piece === 'bP' && ty === 0)) next[to] = piece[0] + promotion;
      return next;
   } // }}}

   move(from, to, promotion = 'Q') { // {{{
   // Programmatic moves may specify a promotion piece; queen is the default.
      coords_of_square_name(to);
      if (!this.allowed_moves(from).includes(to)) return false;
      const piece = this.pieces[from];
      const [x, y] = coords_of_square_name(from);
      const [tx, ty] = coords_of_square_name(to);
   // Track pawn moves and alternate the single-letter side to move.
      if (piece[1] === 'P' && (ty === 0 || ty === 7) && !['Q', 'R', 'B', 'N'].includes(promotion)) return false;
   // Move existing images and handle captures and castling before updating metadata.
      this.select_square(null);
      const affected = new Set([from, to]);
      const image = this.squares[from].firstElementChild;
      if (piece[1] === 'P' && to === this.enPassant && x !== tx && !this.pieces[to]) {
         const captured = square_name_of_coords(tx, y);
         this.squares[captured].replaceChildren();
         affected.add(captured);
      }
      if (piece[1] === 'K' && Math.abs(tx - x) === 2) {
         const rook_from = square_name_of_coords(tx > x ? 7 : 0, y);
         const rook_to = square_name_of_coords(tx > x ? tx - 1 : tx + 1, y);
         this.squares[rook_to].replaceChildren(this.squares[rook_from].firstElementChild);
         affected.add(rook_from);
         affected.add(rook_to);
      }
      this.squares[to].replaceChildren(image);
      this.pieces = this.positionAfter(from, to, promotion);
   // Replace the pawn image when the move promotes it.
      if (this.pieces[to] !== piece) {
         this.squares[to].replaceChildren();
         load_piece_svg_into_el(this.pieces[to], this.squares[to]);
      }
      for (const name of affected) this.update_square(name);
      this.moved.add(from);
      this.moved.add(to);
      this.enPassant = piece[1] === 'P' && Math.abs(ty - y) === 2 ? square_name_of_coords(x, (y + ty) / 2) : null;
      this.turn = this.turn === 'w' ? 'b' : 'w';
      return true;
   } // }}}

   choosePromotion(from, to) { // {{{
   // Ask for a promotion before completing a move made on the board.
      const dialog = document.createElement('dialog');
      const heading = document.createElement('p');
      heading.textContent = 'Promote pawn to:';
      dialog.append(heading);

      for (const [piece, label] of [['Q', 'Queen'], ['R', 'Rook'], ['B', 'Bishop'], ['N', 'Knight']]) {
         const piece_el = document.createElement('button');
         piece_el.type = 'button';

      // Show the matching piece artwork while keeping its name accessible.
         piece_el.className = 'chess-promotion-piece';
         piece_el.setAttribute('aria-label', label);
         piece_el.title = label;

      // Use the pawn's color for each promotion choice.
         load_piece_svg_into_el(color_of_piece(this.pieces[from]) + piece, piece_el);

         piece_el.addEventListener('click', () => {
            dialog.close();
            this.move(from, to, piece);
         });
         dialog.append(piece_el);
      }
      dialog.addEventListener('close', () => dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
   } // }}}

   createBoard() { // {{{
   // Create the squares and their event handlers
      this.squares = {};
      this.board_div.classList.add('chess-board');
      this.board_div.replaceChildren();

      for (let y = 7; y >= 0; y--) { // {{{
         for (let x = 0; x < 8; x++) {
            const name = square_name_of_coords(x, y);
            const square_el = document.createElement('button');
            square_el.type = 'button';
            square_el.className = `chess-square ${(x + y) % 2 ? 'light' : 'dark'}`;
         // Give empty squares an accessible name from the start.
            square_el.setAttribute('aria-label', name);

         // Position squares inside the coordinate border.
            square_el.style.gridColumn = x + 2;
            square_el.style.gridRow = 9 - y;
            square_el.addEventListener('click', () => {
              // Offer promotion only for a legal move to the last rank.
               const piece = this.pieces[this.selected];
               if (piece && piece[1] === 'P' && (y === 0 || y === 7) && this.allowed_moves(this.selected).includes(name)) {
                  this.choosePromotion(this.selected, name);
                  return;
               }
               if (this.selected && this.move(this.selected, name)) return;
            // Update only the old and new selection highlights.
               this.select_square(this.pieces[name] && color_of_piece(this.pieces[name]) === this.turn ? name : null);
            });
            this.squares[name] = square_el;
            this.board_div.append(square_el);
         }
      } // }}}

   // Frame the playing area inside the coordinate border.
      const frame = document.createElement('span');
      frame.className = 'chess-board-frame';
      frame.setAttribute('aria-hidden', 'true');
      this.board_div.append(frame);

   // Label both sides of every file and rank.
      for (let i = 0; i < 8; i++) { // {{{
         for (const edge of [1, 10]) {
            const file = document.createElement('span');
            file.className = 'chess-coordinate';
            file.textContent = files[i];
            file.style.gridColumn = i + 2;
            file.style.gridRow = edge;
            file.setAttribute('aria-hidden', 'true');
            this.board_div.append(file);

            const rank = document.createElement('span');
            rank.className = 'chess-coordinate';
            rank.textContent = 8 - i;
            rank.style.gridColumn = edge;
            rank.style.gridRow = i + 2;
            rank.setAttribute('aria-hidden', 'true');
            this.board_div.append(rank);
         }
      } // }}}

   } // }}}

   update_square(name) { // {{{
   // Keep the cursor and accessible label in sync with the square's contents.
      const piece = this.pieces[name];
      const button = this.squares[name];
      button.classList.toggle('occupied', Boolean(piece));
      button.setAttribute('aria-label', `${name}${piece ? ` ${piece}` : ''}`);
   } // }}}

   select_square(name) { // {{{
   // Change only the highlights belonging to the old and new selections.
      if (this.selected) this.squares[this.selected].classList.remove('selected');
      for (const destination of this.destinations) this.squares[destination].classList.remove('destination');
      this.selected = name;
      this.destinations = name ? this.allowed_moves(name) : [];
      if (name) this.squares[name].classList.add('selected');
      for (const destination of this.destinations) this.squares[destination].classList.add('destination');
   } // }}}

} // }}}
