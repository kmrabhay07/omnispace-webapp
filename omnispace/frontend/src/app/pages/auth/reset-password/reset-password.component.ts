import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../../core/services/auth.service';
import { FluidBackdropComponent } from '../../../shared/components/fluid-backdrop/fluid-backdrop.component';

@Component({
  selector: 'app-reset-password',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, FluidBackdropComponent],
  template: `
    <div class="auth-page">
      <aside class="auth-story">
        <app-fluid-backdrop />
        <div class="story-content">
          <span class="eyebrow">ACCOUNT RECOVERY</span>
          <h1>Choose a<br><em>new password.</em></h1>
          <p>Use at least 8 characters to keep your listings and designs secure.</p>
          <div class="story-mark" aria-hidden="true">✳</div>
          <span class="story-caption">DISCOVER. IMAGINE. MAKE IT YOURS.</span>
        </div>
      </aside>
      <section class="auth-form-wrap">
        <div class="auth-card animate-fade-in">
          <a routerLink="/login" class="back-link">← Back to sign in</a>
          <div class="auth-header">
            <span class="eyebrow">SET NEW PASSWORD</span>
            <h2>Reset password</h2>
            <p>Enter your new password below.</p>
          </div>
          <p *ngIf="message" class="info-alert">{{ message }}</p>
          <p *ngIf="error" role="alert" class="form-error">{{ error }}</p>
          <form (ngSubmit)="onSubmit()" #form="ngForm" *ngIf="!message">
            <div class="form-group">
              <label for="reset-pass">New password (min 8 chars)</label>
              <input id="reset-pass" type="password" [(ngModel)]="newPassword" name="newPassword" required minlength="8" maxlength="72" autocomplete="new-password" placeholder="At least 8 characters">
            </div>
            <button type="submit" [disabled]="busy || form.invalid || !token" class="btn btn-secondary btn-full">
              {{ busy ? 'Updating…' : 'Update password' }} <i class="fa-solid fa-check" aria-hidden="true"></i>
            </button>
          </form>
          <div class="auth-footer" *ngIf="message"><a routerLink="/login">Continue to sign in →</a></div>
        </div>
      </section>
    </div>
  `,
  styleUrl: '../auth-panel.scss'
})
export class ResetPasswordComponent implements OnInit {
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef);

  token = '';
  newPassword = '';
  busy = false;
  message = '';
  error = '';

  ngOnInit() {
    this.token = this.route.snapshot.queryParams['token'] || '';
    if (!this.token) {
      this.error = 'Missing reset token. Please request a new password reset link.';
    }
  }

  onSubmit() {
    if (this.busy || !this.token) return;
    this.busy = true;
    this.error = '';
    this.auth.resetPassword(this.token, this.newPassword).subscribe({
      next: res => {
        this.busy = false;
        this.message = res.message || 'Password updated successfully. You can now sign in.';
        this.cdr.markForCheck();
        setTimeout(() => void this.router.navigate(['/login']), 2000);
      },
      error: err => {
        this.busy = false;
        this.error = err.error?.message || 'Invalid or expired reset link.';
        this.cdr.markForCheck();
      }
    });
  }
}
